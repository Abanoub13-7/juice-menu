-- Delivery: the time the guest asked for.
--
-- A guest can ask for «في أقرب وقت» (no time stored) or a time inside the shop's
-- own delivery hours. The server judges the moment against those hours in the
-- shop's timezone before it saves it, so a stale page or a hand-made call cannot
-- book a closed slot. The 06:00 trading day is untouched: an order still belongs
-- to the day it was placed.

alter table public.orders add column if not exists requested_for timestamp with time zone;

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text DEFAULT 'cash'::text, p_customer_location jsonb DEFAULT NULL::jsonb, p_requested_for timestamp with time zone DEFAULT NULL::timestamp with time zone)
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
  if not coalesce(shop_row.delivery_enabled, false) then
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
  if p_customer_address is null or char_length(p_customer_address) > 300 then
    raise exception 'Delivery address is required';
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

  if location_json is not null then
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
  area_fee := coalesce((area_row->>'fee')::numeric, 0);
  -- A pin is priced from the distance it proves. With no pin nothing proves where
  -- the guest is, so the order carries the highest band the shop has: a guest can no
  -- longer pick a cheap ring they are not standing in, and the staff put the right
  -- band on it when they call to confirm. The band they picked is still kept for
  -- them, as the name on the order.
  if location_json is null then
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
  if not today_ok then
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

  if subtotal < coalesce(shop_row.delivery_minimum, 0) then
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
        'delivery', p_customer_name, p_customer_phone, p_customer_address,
        area_row->>'name', area_fee, p_payment_method, false, location_json, distance_km, p_requested_for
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
    'delivery_area', area_row->>'name',
    'payment_method', p_payment_method,
    'delivery_confirmed', false,
    'customer_location', location_json,
    'distance_km', distance_km,
    'requested_for', p_requested_for,
    'created_at', new_order.created_at
  );
end;
$function$
;

-- A database that already carries the later shape of this function (an extra column)
-- cannot be replaced in place: Postgres refuses a change of return type (SQLSTATE
-- 42P13). Dropping it first keeps this file replayable on a preview branch.
drop function if exists public.list_order_delivery_info(uuid[]);

CREATE OR REPLACE FUNCTION public.list_order_delivery_info(p_order_ids uuid[])
 RETURNS TABLE(id uuid, channel text, customer_name text, customer_phone text, customer_address text, delivery_area text, delivery_fee numeric, delivery_distance_km numeric, payment_method text, delivery_confirmed boolean, customer_location jsonb, requested_for timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  s text;
begin
  -- The board reads delivery details for the orders it already shows. The orders
  -- table itself is closed to shop accounts, so this hands back only the delivery
  -- columns of the shop the caller belongs to, and nothing at all to anyone else.
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_order_ids is null or array_length(p_order_ids, 1) is null then
    return;
  end if;
  if array_length(p_order_ids, 1) > 200 then
    raise exception 'Too many orders';
  end if;
  for s in select distinct o.shop_id from public.orders o where o.id = any(p_order_ids) loop
    perform public.assert_shop_member(s, array['owner','admin','barista']);
  end loop;
  return query
    select o.id, o.channel, o.customer_name, o.customer_phone, o.customer_address,
           o.delivery_area, o.delivery_fee, o.delivery_distance_km,
           o.payment_method, o.delivery_confirmed, o.customer_location, o.requested_for
      from public.orders o
     where o.id = any(p_order_ids)
       and o.channel = 'delivery';
end;
$function$
;

grant execute on function public.list_order_delivery_info(uuid[]) to authenticated;
revoke all on function public.list_order_delivery_info(uuid[]) from public, anon;

CREATE OR REPLACE FUNCTION public.public_delivery_tracking(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare result jsonb;
begin
  select jsonb_build_object(
    'id', o.id,
    'display_code', o.display_code,
    'status', o.status,
    'delivery_confirmed', coalesce(o.delivery_confirmed, true),
    'customer_name', o.customer_name,
    -- A tracking link is shareable, so the number it shows is masked: the guest
    -- still recognises their own order by the last four digits, and the full
    -- number stays on the staff side, where the call is made.
    'customer_phone', case
      when o.customer_phone is null then null
      when char_length(o.customer_phone) >= 8 then left(o.customer_phone, 3) || '****' || right(o.customer_phone, 4)
      else '****' || right(o.customer_phone, 4)
    end,
    'customer_address', o.customer_address,
    'customer_location', o.customer_location,
    'delivery_distance_km', o.delivery_distance_km,
    'delivery_area', o.delivery_area,
    'delivery_fee', o.delivery_fee,
    'requested_for', o.requested_for,
    'payment_method', o.payment_method,
    'total_amount', o.total_amount,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'shop', jsonb_build_object('id', s.id, 'name_ar', s.name_ar, 'name_en', s.name_en, 'phone', s.phone)
  )
  into result
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.public_token = p_token
    and o.channel = 'delivery'
    and o.created_at >= now() - interval '48 hours';
  return result;
end;
$function$
;
