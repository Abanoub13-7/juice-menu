-- ---------------------------------------------------------------------------
-- Pickup: the customer collects from the shop.
--
-- A delivery order needs an area, a fee, an address and a location; a table order
-- needs an open table session. Nothing sat in between, so a guest in a hurry had no
-- way to say "I am coming to you".
--
-- One function writes both. `place_delivery_order` gains a channel that defaults to
-- 'delivery', so every existing caller and the edge function behave exactly as before,
-- and a pickup order skips the delivery-only rules: no area, no fee, no address, no
-- location, no delivery minimum. Everything else - the item and add-on pricing, the
-- duplicate-code retry, the one-number flood ceiling, the notifications - is the same
-- code, because it is the same function.
--
-- A pickup order also lands as delivery_confirmed, because there is nothing for the
-- staff to confirm on the phone, and it walks the short status sequence: new,
-- preparing, ready, completed.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text DEFAULT 'cash'::text, p_customer_location jsonb DEFAULT NULL::jsonb, p_requested_for timestamp with time zone DEFAULT NULL::timestamp with time zone, p_channel text DEFAULT 'delivery'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  shop_row public.shops;
  item jsonb;
  catalog_row record;
  new_order public.orders;
  item_quantity integer;
  item_size text;
  item_product_id text;
  item_notes text;
  item_addon_ids jsonb;
  item_addons jsonb;
  item_addons_total numeric(10,2);
  matched_addons integer;
  subtotal numeric(10,2) := 0;
  item_count integer := 0;
  area_row jsonb;
  area_fee numeric(10,2);
  generated_code text;
  local_now timestamp;
  dow integer;
  win jsonb;
  open_at time;
  close_at time;
  today_ok boolean := false;
  yesterday_win jsonb;
  location_json jsonb;
  distance_km numeric;
  local_req timestamp;
  req_dow integer;
  req_win jsonb;
  req_ok boolean := false;
begin
  if nullif(btrim(p_shop_id), '') is null then
    raise exception 'Shop is required';
  end if;
  select * into shop_row from public.shops where id = p_shop_id and is_active;
  if not found then
    raise exception 'Unknown or inactive shop';
  end if;
  if p_channel not in ('delivery', 'pickup') then
    raise exception 'Unknown order channel';
  end if;
  if p_channel = 'delivery' and not coalesce(shop_row.delivery_enabled, false) then
    raise exception 'Delivery is closed for this shop';
  end if;

  p_customer_name := nullif(btrim(p_customer_name), '');
  p_customer_phone := nullif(btrim(p_customer_phone), '');
  p_customer_address := nullif(btrim(p_customer_address), '');
  if p_customer_name is null or char_length(p_customer_name) > 80 then
    raise exception 'Customer name is required';
  end if;
  -- The number is stored in one shape: eleven digits starting 010, 011, 012 or 015.
  -- Anything else a phone can send (spaces, dashes, an Arabic-Indic keyboard, a
  -- +20 or 0020 prefix) is turned into that shape before it is judged, and a number
  -- whose nine digits are all the same is refused as junk.
  p_customer_phone := public.normalize_egyptian_mobile(p_customer_phone);
  if p_customer_phone is null or p_customer_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'A valid Egyptian mobile number is required';
  end if;
  if substr(p_customer_phone, 3) ~ '^(.)\1{8}$' then
    raise exception 'A valid Egyptian mobile number is required';
  end if;
  -- A pickup order has no address to give: the customer is coming to the shop.
  if p_channel = 'delivery' then
    if p_customer_address is null or char_length(p_customer_address) > 300 then
      raise exception 'Delivery address is required';
    end if;
  end if;

  -- One number may not flood the board: three open orders in the last hour is the
  -- ceiling. A phone with no open orders is never blocked, and an order that has
  -- been completed or cancelled does not count against it.
  if (
    select count(*)
      from public.orders o
     where o.shop_id = p_shop_id
       and o.customer_phone = p_customer_phone
       and o.status in ('new', 'preparing', 'ready')
       and o.created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many open orders from this number';
  end if;

  if p_customer_location is not null then
    if jsonb_typeof(p_customer_location) <> 'object'
       or (p_customer_location->>'lat') is null
       or (p_customer_location->>'lng') is null
       or (p_customer_location->>'lat')::numeric not between -90 and 90
       or (p_customer_location->>'lng')::numeric not between -180 and 180 then
      raise exception 'Invalid customer location';
    end if;
    location_json := jsonb_build_object(
      'lat', (p_customer_location->>'lat')::numeric,
      'lng', (p_customer_location->>'lng')::numeric
    );
  end if;

  p_payment_method := coalesce(nullif(btrim(p_payment_method), ''), 'cash');
  if p_payment_method not in ('cash', 'vodafone_cash') then
    raise exception 'Unknown payment method';
  end if;
  if p_payment_method = 'cash' and not coalesce(shop_row.delivery_payment_cash, true) then
    raise exception 'Cash is not accepted for delivery';
  end if;
  if p_payment_method = 'vodafone_cash' then
    if not coalesce(shop_row.delivery_payment_vodafone, false)
       or nullif(btrim(shop_row.delivery_vodafone_number), '') is null then
      raise exception 'Vodafone Cash is not available';
    end if;
  end if;

  if p_channel <> 'delivery' then
    area_row := null;
  elsif location_json is not null then
    -- The pin decides the band: the shop's own point, the guest's point, and the
    -- smallest ring that holds the distance. The area list is only a fallback for a
    -- guest who would not share their place.
    if shop_row.latitude is null or shop_row.longitude is null then
      raise exception 'Delivery location is not set for this shop';
    end if;
    distance_km := 6371 * 2 * asin(sqrt(
      power(sin(radians(((location_json->>'lat')::numeric - shop_row.latitude) / 2)), 2)
      + cos(radians(shop_row.latitude)) * cos(radians((location_json->>'lat')::numeric))
        * power(sin(radians(((location_json->>'lng')::numeric - shop_row.longitude) / 2)), 2)
    ));
    select value into area_row
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where coalesce((a.value->>'active')::boolean, true)
       and coalesce((a.value->>'radius_km')::numeric, 0) > 0
       and distance_km <= (a.value->>'radius_km')::numeric
     order by (a.value->>'radius_km')::numeric asc
     limit 1;
    if area_row is null then
      raise exception 'We do not deliver to this location';
    end if;
  else
    select value into area_row
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where a.value->>'id' = p_area_id
       and coalesce((a.value->>'active')::boolean, true)
     limit 1;
    if area_row is null then
      raise exception 'This area is not covered for delivery';
    end if;
  end if;
  area_fee := case when p_channel = 'delivery' then coalesce((area_row->>'fee')::numeric, 0) else 0 end;
  -- A pin is priced from the distance it proves. With no pin nothing proves where
  -- the guest is, so the order carries the highest band the shop has: a guest can no
  -- longer pick a cheap ring they are not standing in, and the staff put the right
  -- band on it when they call to confirm. The band they picked is still kept for
  -- them, as the name on the order.
  if p_channel = 'delivery' and location_json is null then
    select greatest(coalesce(max(coalesce((a.value->>'fee')::numeric, 0)), 0), area_fee)
      into area_fee
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where coalesce((a.value->>'active')::boolean, true);
    area_fee := coalesce(area_fee, 0);
  end if;
  if area_fee < 0 then raise exception 'Invalid delivery fee'; end if;

  local_now := now() at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
  dow := extract(dow from local_now)::integer;
  win := coalesce(shop_row.delivery_hours -> dow::text, '{}'::jsonb);
  if coalesce((win->>'closed')::boolean, false) = false
     and win ? 'open' and win ? 'close' then
    open_at := (win->>'open')::time;
    close_at := (win->>'close')::time;
    if close_at > open_at then
      today_ok := local_now::time >= open_at and local_now::time < close_at;
    else
      today_ok := local_now::time >= open_at;
      yesterday_win := coalesce(shop_row.delivery_hours -> (((dow + 6) % 7)::text), '{}'::jsonb);
      if not today_ok
         and coalesce((yesterday_win->>'closed')::boolean, false) = false
         and yesterday_win ? 'open' and yesterday_win ? 'close'
         and (yesterday_win->>'close')::time <= (yesterday_win->>'open')::time then
        today_ok := local_now::time < (yesterday_win->>'close')::time;
      end if;
    end if;
  end if;
  -- Open now, or a time the guest picked inside the shop's hours: scheduling is the
  -- whole point of picking a later hour, so a closed shop no longer refuses it.
  if not today_ok and p_requested_for is null then
    raise exception 'Delivery is closed right now';
  end if;

  -- A time the guest asked for is judged against the shop's own hours on that
  -- day, in the shop's own timezone: a slot the shop is shut for never gets in.
  if p_requested_for is not null then
    if p_requested_for < now() + interval '10 minutes' then
      raise exception 'The requested time is too soon';
    end if;
    if p_requested_for > now() + interval '7 days' then
      raise exception 'The requested time is too far ahead';
    end if;
    local_req := p_requested_for at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
    req_dow := extract(dow from local_req)::integer;
    req_win := coalesce(shop_row.delivery_hours -> req_dow::text, '{}'::jsonb);
    if coalesce((req_win->>'closed')::boolean, false) = false
       and req_win ? 'open' and req_win ? 'close' then
      if (req_win->>'close')::time > (req_win->>'open')::time then
        req_ok := local_req::time >= (req_win->>'open')::time and local_req::time < (req_win->>'close')::time;
      else
        req_ok := local_req::time >= (req_win->>'open')::time or local_req::time < (req_win->>'close')::time;
      end if;
    end if;
    if not req_ok then
      raise exception 'The shop does not deliver at that time';
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item';
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_count := item_count + 1;
    if item_count > 100 then raise exception 'Too many order items'; end if;
    item_product_id := item->>'product_id';
    item_size := item->>'size';
    if item_product_id is null or item_size is null
      or jsonb_typeof(item->'quantity') is distinct from 'number' then
      raise exception 'Invalid order item';
    end if;
    if item ? 'notes' and jsonb_typeof(item->'notes') not in ('string', 'null') then
      raise exception 'Invalid order item notes';
    end if;
    item_notes := nullif(btrim(item->>'notes'), '');
    if item_notes is not null and char_length(item_notes) > 500 then
      raise exception 'Order item notes are too long';
    end if;
    if (item->>'quantity')::numeric <> trunc((item->>'quantity')::numeric) then
      raise exception 'Quantity must be an integer';
    end if;
    item_quantity := (item->>'quantity')::integer;
    if item_quantity < 1 or item_quantity > 50 then
      raise exception 'Invalid quantity';
    end if;

    item_addon_ids := coalesce(item->'addon_ids', '[]'::jsonb);
    if jsonb_typeof(item_addon_ids) <> 'array' or jsonb_array_length(item_addon_ids) > 20 then
      raise exception 'Invalid add-ons';
    end if;
    if exists (
      select 1 from jsonb_array_elements(item_addon_ids) as addon(value)
      where jsonb_typeof(addon.value) <> 'string'
    ) then
      raise exception 'Invalid add-ons';
    end if;
    select coalesce(
             jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'price', a.price) order by a.sort_order, a.id),
             '[]'::jsonb
           ),
           coalesce(sum(a.price), 0),
           count(*)::integer
      into item_addons, item_addons_total, matched_addons
      from public.menu_addons as a
     where a.shop_id = p_shop_id
       and a.is_active
       and a.id in (select jsonb_array_elements_text(item_addon_ids))
       and not exists (
         select 1 from public.menu_product_addons as pa
          where pa.shop_id = p_shop_id
            and pa.product_id = item_product_id
            and pa.addon_id = a.id
            and (not pa.allowed
                 or (pa.allowed_sizes is not null
                     and not (public.canonical_size(item_size) = any(pa.allowed_sizes))))
       )
       and not exists (
         select 1 from public.menu_product_addons_off as off
          where off.shop_id = p_shop_id and off.product_id = item_product_id
       )
       and not (public.canonical_size(item_size) = any(coalesce(shop_row.addon_blocked_sizes, array[]::text[])));
    if matched_addons <> jsonb_array_length(item_addon_ids) then
      raise exception 'One or more selected add-ons are unavailable';
    end if;

    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where shop_id = p_shop_id
      and product_id = item_product_id
      and size = coalesce(public.canonical_size(item_size), item_size)
      and is_active
      and product_is_active;
    if not found then raise exception 'Invalid or inactive product or size'; end if;
    subtotal := subtotal + (catalog_row.unit_price + item_addons_total) * item_quantity;
  end loop;

  if p_channel = 'delivery' and subtotal < coalesce(shop_row.delivery_minimum, 0) then
    raise exception 'Order is below the delivery minimum';
  end if;

  loop
    generated_code := 'CD-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    begin
      insert into public.orders (
        shop_id, display_code, status, total_amount, table_session_id, table_number,
        channel, customer_name, customer_phone, customer_address,
        delivery_area, delivery_fee, payment_method, delivery_confirmed, customer_location, delivery_distance_km, requested_for
      ) values (
        p_shop_id, generated_code, 'new', subtotal + area_fee, null, null,
        p_channel, p_customer_name, p_customer_phone,
        case when p_channel = 'pickup' then null else p_customer_address end,
        case when p_channel = 'pickup' then null else area_row->>'name' end,
        area_fee, p_payment_method, p_channel = 'pickup',
        case when p_channel = 'pickup' then null else location_json end,
        case when p_channel = 'pickup' then null else distance_km end,
        p_requested_for
      )
      returning * into new_order;
      exit;
    exception when unique_violation then
    end;
  end loop;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_product_id := item->>'product_id';
    item_size := item->>'size';
    item_quantity := (item->>'quantity')::integer;
    item_notes := nullif(btrim(item->>'notes'), '');
    item_addon_ids := coalesce(item->'addon_ids', '[]'::jsonb);
    select coalesce(
             jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'price', a.price) order by a.sort_order, a.id),
             '[]'::jsonb
           ),
           coalesce(sum(a.price), 0)
      into item_addons, item_addons_total
      from public.menu_addons as a
     where a.shop_id = p_shop_id
       and a.is_active
       and a.id in (select jsonb_array_elements_text(item_addon_ids))
       and not exists (
         select 1 from public.menu_product_addons as pa
          where pa.shop_id = p_shop_id
            and pa.product_id = item_product_id
            and pa.addon_id = a.id
            and (not pa.allowed
                 or (pa.allowed_sizes is not null
                     and not (public.canonical_size(item_size) = any(pa.allowed_sizes))))
       )
       and not exists (
         select 1 from public.menu_product_addons_off as off
          where off.shop_id = p_shop_id and off.product_id = item_product_id
       )
       and not (public.canonical_size(item_size) = any(coalesce(shop_row.addon_blocked_sizes, array[]::text[])));
    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where shop_id = p_shop_id
      and product_id = item_product_id
      and size = coalesce(public.canonical_size(item_size), item_size)
      and is_active
      and product_is_active;
    insert into public.order_items (
      order_id, product_id, product_name_snapshot, size, quantity,
      unit_price, subtotal, notes, addons, addons_total
    ) values (
      new_order.id, catalog_row.product_id, catalog_row.product_name, catalog_row.size,
      item_quantity, catalog_row.unit_price,
      (catalog_row.unit_price + item_addons_total) * item_quantity,
      item_notes, item_addons, item_addons_total
    );
  end loop;

  return jsonb_build_object(
    'id', new_order.id,
    'public_token', new_order.public_token,
    'display_code', new_order.display_code,
    'total_amount', new_order.total_amount,
    'subtotal', subtotal,
    'delivery_fee', area_fee,
    'delivery_area', case when p_channel = 'pickup' then null else area_row->>'name' end,
    'payment_method', p_payment_method,
    'delivery_confirmed', p_channel = 'pickup',
    'customer_location', case when p_channel = 'pickup' then null else location_json end,
    'distance_km', case when p_channel = 'pickup' then null else distance_km end,
    'requested_for', p_requested_for,
    'created_at', new_order.created_at
  );
end;
$function$
;

-- The orders table only knew table, menu and delivery. Pickup joins them, and the
-- constraint is widened rather than dropped, so nothing else about a channel changes.
alter table public.orders drop constraint if exists orders_channel_check;
alter table public.orders add constraint orders_channel_check
  check (channel = any (array['table'::text, 'menu'::text, 'delivery'::text, 'pickup'::text]));

-- The pickup call the app makes: the same order, with the delivery-only arguments empty.
create or replace function public.place_pickup_order(
  p_shop_id text,
  p_items jsonb,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text default 'cash',
  p_requested_for timestamp with time zone default null
)
returns jsonb
language sql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
  select public.place_delivery_order(
    p_shop_id, p_items, p_customer_name, p_customer_phone,
    null, null, p_payment_method, null, p_requested_for, 'pickup'
  );
$function$;

revoke all on function public.place_pickup_order(text, jsonb, text, text, text, timestamp with time zone) from public;
grant execute on function public.place_pickup_order(text, jsonb, text, text, text, timestamp with time zone) to anon, authenticated;

-- the new signature keeps the grant the old one had
revoke all on function public.place_delivery_order(text, jsonb, text, text, text, text, text, jsonb, timestamp with time zone, text) from public;
grant execute on function public.place_delivery_order(text, jsonb, text, text, text, text, text, jsonb, timestamp with time zone, text) to anon, authenticated;

-- The flood ceiling counted delivery orders only. A pickup order reaches the same
-- board, so it is counted too; the captcha stays on the delivery path, which is the
-- one the edge function guards.
create or replace function public.orders_enforce_delivery_cap()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  cap integer;
  recent integer;
  pass_id text;
begin
  if coalesce(new.channel, '') not in ('delivery', 'pickup') then
    return new;
  end if;

  cap := coalesce(
    (select nullif(btrim(s.value), '')::integer
       from public.platform_settings s
      where s.key = 'delivery_orders_per_hour'),
    20);
  if cap is not null and cap > 0 then
    perform pg_advisory_xact_lock(hashtext('delivery-cap:' || new.shop_id));

    select count(*) into recent
      from public.orders o
     where o.shop_id = new.shop_id
       and o.channel in ('delivery', 'pickup')
       and o.created_at > now() - interval '1 hour';

    if recent >= cap then
      raise exception 'This shop has too many delivery orders right now, please try again shortly';
    end if;
  end if;

  if coalesce(new.channel, '') = 'delivery' and public.captcha_enabled() then
    pass_id := coalesce(current_setting('request.headers', true)::json ->> 'x-captcha-pass', '');
    if pass_id = '' then
      raise exception 'Please finish the quick check and try again';
    end if;
    begin
      update public.captcha_passes p
         set used_at = now()
       where p.id = pass_id::uuid
         and p.used_at is null
         and p.expires_at > now();
    exception when invalid_text_representation then
      raise exception 'Please finish the quick check and try again';
    end;
    if not found then
      raise exception 'Please finish the quick check and try again';
    end if;
  end if;

  return new;
end;
$$;
