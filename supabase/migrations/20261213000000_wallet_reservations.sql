-- An unpaid wallet reservation is not an order. Only an actual order insert can
-- make a ticket, sales row, or push. Receipt bytes are held transactionally, so
-- cancelled/failed uploads cannot leave a Storage object behind.
create schema if not exists wallet_private;
revoke all on schema wallet_private from public, anon, authenticated, service_role;
create table wallet_private.wallet_reservations (
  token_hash bytea primary key,
  reference uuid unique not null default gen_random_uuid(),
  shop_id text not null,
  code text not null check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  unique (shop_id, code),
  phone text not null,
  channel text not null check (channel in ('delivery','pickup')),
  snapshot jsonb not null,
  requested_for timestamptz,
  created_at timestamptz not null default now(),
  pay_by timestamptz not null,
  recover_by timestamptz not null,
  receipt bytea,
  receipt_type text,
  received_at timestamptz,
  resolved_at timestamptz,
  order_id uuid unique,
  check ((receipt is null) = (received_at is null)),
  check (receipt is null or octet_length(receipt) between 1 and 8388608)
);
create index wallet_reservations_shop_phone on wallet_private.wallet_reservations(shop_id, phone, pay_by);
create index wallet_reservations_cleanup on wallet_private.wallet_reservations(recover_by) where receipt is null;
alter table wallet_private.wallet_reservations enable row level security;
revoke all on wallet_private.wallet_reservations from public, anon, authenticated, service_role;

create or replace function public.validate_online_order(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text DEFAULT 'cash'::text, p_customer_location jsonb DEFAULT NULL::jsonb, p_requested_for timestamp with time zone DEFAULT NULL::timestamp with time zone, p_channel text DEFAULT 'delivery'::text, p_payment_proof text DEFAULT NULL::text, p_reserving boolean default false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  shop_row public.shops;
  item jsonb;
  catalog_row record;
  snapshots jsonb := '[]'::jsonb;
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
  allowed_date date;
  today_has_hours boolean := false;
  next_win jsonb;
  day_step integer;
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
  if p_reserving and not public.shop_is_serving(p_shop_id) then raise exception 'Shop is not taking orders'; end if;
  if p_reserving and not coalesce(shop_row.delivery_payment_cash,true) then raise exception 'Vodafone Cash is not available'; end if;
  if p_reserving and p_channel='delivery' and p_customer_location is null then raise exception 'A pin inside the delivery area is required'; end if;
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
  ) + (case when p_reserving then (select count(*) from wallet_private.wallet_reservations r where r.shop_id = p_shop_id and r.phone = p_customer_phone and r.order_id is null and r.pay_by > now()) else 0 end) >= 3 then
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

  -- A wallet payment is not a promise to pay later: the guest has already sent the
  -- money, so the order carries the picture of that transfer and the board can check
  -- it before anything is prepared. The path is the one the upload wrote, and it has
  -- to sit under this shop's own folder, so one shop can never point at another's file.
  p_payment_proof := nullif(btrim(p_payment_proof), '');
  if p_payment_method = 'vodafone_cash' and not p_reserving then
    if p_payment_proof is null then
      raise exception 'A transfer proof is required for a wallet payment';
    end if;
    if p_payment_proof !~ ('^' || regexp_replace(p_shop_id, '[^A-Za-z0-9_-]', '', 'g')
                           || '/[A-Za-z0-9][A-Za-z0-9._-]*$')
       or p_payment_proof ~ '\.\.' then
      raise exception 'Invalid transfer proof';
    end if;
  else
    -- cash leaves no transfer behind, so a path on a cash order would be a stray file
    p_payment_proof := null;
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

  -- The guest books the rest of today, or - when today has no hours left at all -
  -- the next day the shop opens. There is no free choice of a later day, so a page
  -- that is an hour stale cannot book something the shop never offered.
  if close_at is not null and open_at is not null then
    if close_at > open_at then
      today_has_hours := local_now::time < close_at;
    else
      -- a window that runs past midnight opens again later today, so the rest of
      -- today is never empty for a shop that trades every day this way
      today_has_hours := true;
    end if;
  end if;
  allowed_date := local_now::date;
  if not today_has_hours then
    allowed_date := null;
    for day_step in 1..7 loop
      next_win := coalesce(shop_row.delivery_hours -> (((dow + day_step) % 7)::text), '{}'::jsonb);
      if coalesce((next_win->>'closed')::boolean, false) = false
         and next_win ? 'open' and next_win ? 'close' then
        allowed_date := local_now::date + day_step;
        exit;
      end if;
    end loop;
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
    if allowed_date is null or local_req::date <> allowed_date then
      raise exception 'Orders can only be booked for today or the next open day';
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
    snapshots := snapshots || jsonb_build_array(jsonb_build_object(
      'product_id', catalog_row.product_id, 'product_name_snapshot', catalog_row.product_name,
      'size', catalog_row.size, 'quantity', item_quantity, 'unit_price', catalog_row.unit_price,
      'subtotal', (catalog_row.unit_price + item_addons_total) * item_quantity,
      'notes', item_notes, 'addons', item_addons, 'addons_total', item_addons_total));
  end loop;

  if p_channel = 'delivery' and subtotal < coalesce(shop_row.delivery_minimum, 0) then
    raise exception 'Order is below the delivery minimum';
  end if;

  return jsonb_build_object('items', snapshots, 'subtotal', subtotal, 'fee', area_fee,
    'area', area_row->>'name', 'distance', distance_km, 'location', location_json,
    'name', p_customer_name, 'phone', p_customer_phone, 'address', p_customer_address,
    'recipient', shop_row.delivery_vodafone_number, 'shop_phone', shop_row.phone,
    'currency', shop_row.currency_label);
end;
$function$;
revoke all on function public.validate_online_order(text,jsonb,text,text,text,text,text,jsonb,timestamptz,text,text,boolean) from public, anon, authenticated, service_role;

create function public.write_online_order(p_id uuid, p_shop text, p_channel text,
  p_requested timestamptz, p_payment text, v jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, extensions as $$
declare r public.orders;
begin
  loop
    insert into public.orders (id, shop_id,display_code,status,total_amount,channel,
      customer_name,customer_phone,customer_address,delivery_area,delivery_fee,payment_method,
      delivery_confirmed,customer_location,delivery_distance_km,requested_for)
    values(p_id,p_shop,'CD-' || upper(substr(encode(gen_random_bytes(4),'hex'),1,5)),
      'new',(v->>'subtotal')::numeric+(v->>'fee')::numeric,p_channel,v->>'name',v->>'phone',
      case when p_channel='delivery' then v->>'address' end,
      case when p_channel='delivery' then v->>'area' end,(v->>'fee')::numeric,p_payment,
      p_channel='pickup' and p_payment='cash',nullif(v->'location','null'::jsonb),
      (v->>'distance')::numeric,p_requested)
    on conflict (display_code) do nothing returning * into r;
    exit when found;
  end loop;
  insert into public.order_items (order_id,product_id,product_name_snapshot,size,quantity,unit_price,subtotal,notes,addons,addons_total)
  select p_id,product_id,product_name_snapshot,size,quantity,unit_price,subtotal,notes,addons,addons_total
    from jsonb_to_recordset(v->'items') as i(product_id text,product_name_snapshot text,size text,
      quantity integer,unit_price numeric,subtotal numeric,notes text,addons jsonb,addons_total numeric);
  return jsonb_build_object('id',r.id,'public_token',r.public_token,'display_code',r.display_code,
    'total_amount',r.total_amount,'subtotal',v->'subtotal','delivery_fee',v->'fee','delivery_area',r.delivery_area,
    'payment_method',p_payment,'delivery_confirmed',r.delivery_confirmed,'customer_location',r.customer_location,
    'distance_km',r.delivery_distance_km,'requested_for',r.requested_for,'payment_proof_path',null,'created_at',r.created_at);
end;
$$;
revoke all on function public.write_online_order(uuid,text,text,timestamptz,text,jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text DEFAULT 'cash'::text, p_customer_location jsonb DEFAULT NULL::jsonb, p_requested_for timestamp with time zone DEFAULT NULL::timestamp with time zone, p_channel text DEFAULT 'delivery'::text, p_payment_proof text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  v jsonb;
begin
  -- Wallet instructions belong to the reservation flow only, including old clients.
  if btrim(p_payment_method) = 'vodafone_cash' then raise exception 'Vodafone Cash is not available'; end if;
  v := public.validate_online_order(p_shop_id,p_items,p_customer_name,p_customer_phone,p_customer_address,
    p_area_id,p_payment_method,p_customer_location,p_requested_for,p_channel,p_payment_proof,false);
  return public.write_online_order(gen_random_uuid(), p_shop_id, p_channel, p_requested_for, 'cash', v);
end;
$function$;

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

  -- A receipt can consume only its own reserved ID. The public order writer cannot supply it.
  -- Serving-state and all other existing order triggers still run.
  if new.payment_method = 'vodafone_cash' and exists (
    select 1 from wallet_private.wallet_reservations r where r.order_id = new.id and r.shop_id = new.shop_id
      and r.receipt is not null
  ) then return new; end if;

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

    recent := recent + (select count(*) from wallet_private.wallet_reservations w
      where w.shop_id=new.shop_id and w.order_id is null and w.created_at>now()-interval '1 hour');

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
-- Installation is fail-closed. Enable only after the app, function and receipt review are verified.
create function public.wallet_checkout_enabled() returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select exists(select 1 from public.platform_settings where key='wallet_checkout_enabled' and value='true');
$$;
revoke all on function public.wallet_checkout_enabled() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.public_delivery_settings(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  shop_row public.shops%rowtype;
  local_now timestamp;
  dow integer;
  win jsonb;
  yesterday_win jsonb;
  today_ok boolean := false;
  open_areas jsonb := '[]'::jsonb;
  area jsonb;
begin
  select * into shop_row from public.shops s where s.id = p_shop_id;
  if shop_row.id is null then raise exception 'Unknown shop'; end if;
  if not coalesce(shop_row.delivery_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;

  for area in select value from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) loop
    if coalesce((area->>'active')::boolean, true) then
      open_areas := open_areas || jsonb_build_array(jsonb_build_object(
        'id', area->>'id', 'name', area->>'name', 'fee', coalesce((area->>'fee')::numeric, 0),
        'radius_km', nullif(area->>'radius_km', '')::numeric));
    end if;
  end loop;

  local_now := now() at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
  dow := extract(dow from local_now)::integer;
  win := coalesce(shop_row.delivery_hours -> dow::text, '{}'::jsonb);
  if coalesce((win->>'closed')::boolean, false) = false
     and win ? 'open' and win ? 'close' then
    if (win->>'close')::time > (win->>'open')::time then
      today_ok := local_now::time >= (win->>'open')::time and local_now::time < (win->>'close')::time;
    else
      today_ok := local_now::time >= (win->>'open')::time;
      yesterday_win := coalesce(shop_row.delivery_hours -> (((dow + 6) % 7)::text), '{}'::jsonb);
      if not today_ok
         and coalesce((yesterday_win->>'closed')::boolean, false) = false
         and yesterday_win ? 'open' and yesterday_win ? 'close'
         and (yesterday_win->>'close')::time <= (yesterday_win->>'open')::time then
        today_ok := local_now::time < (yesterday_win->>'close')::time;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'enabled', true,
    'name', coalesce(shop_row.delivery_name, 'دليفري'),
    'minimum', coalesce(shop_row.delivery_minimum, 0),
    'hours', coalesce(shop_row.delivery_hours, '{}'::jsonb),
    'areas', open_areas,
    'payment_cash', coalesce(shop_row.delivery_payment_cash, true),
    'payment_vodafone', coalesce(shop_row.delivery_payment_vodafone, false),
    'wallet_reservations', coalesce(shop_row.delivery_payment_vodafone, false) and public.wallet_checkout_enabled() and public.captcha_enabled() and public.shop_is_serving(p_shop_id),
    'estimate', coalesce(shop_row.delivery_estimate, ''),
    'latitude', shop_row.latitude,
    'longitude', shop_row.longitude,
    'today', jsonb_build_object('day', dow, 'window', win, 'open_now', today_ok),
    'turnstile_site_key', case
      when public.captcha_enabled()
        then coalesce((select c.turnstile_site_key from public.captcha_config c where c.id), '')
      else '' end
  );
end;
$function$;

create function public.wallet_reservation_view(p_shop text, p_token uuid) returns jsonb
language sql security definer set search_path = pg_catalog, public, extensions as $$
  select jsonb_build_object('reference',r.reference,'code',r.code,'pay_by',r.pay_by,'recover_by',r.recover_by,
    'server_time',statement_timestamp(),'total',(r.snapshot->>'subtotal')::numeric+(r.snapshot->>'fee')::numeric,
    'currency',r.snapshot->>'currency','shop_phone',r.snapshot->>'shop_phone',
    'recipient',case when now()<r.pay_by and r.receipt is null then r.snapshot->>'recipient' end,
    'receipt_received',r.receipt is not null,'late',r.received_at>=r.pay_by,
    'order_token',o.public_token,'order_id',o.id,'display_code',o.display_code,'created_at',o.created_at)
  from wallet_private.wallet_reservations r left join public.orders o on o.id=r.order_id
  where r.shop_id=p_shop and r.token_hash=digest(p_token::text,'sha256')
    and (r.recover_by>now() or r.receipt is not null);
$$;
revoke all on function public.wallet_reservation_view(text,uuid) from public;
grant execute on function public.wallet_reservation_view(text,uuid) to anon,authenticated,service_role;

create function public.reserve_wallet_order(p_shop text,p_token uuid,p_items jsonb,p_name text,p_phone text,
  p_address text,p_area text,p_location jsonb,p_requested timestamptz,p_channel text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, extensions as $$
declare v jsonb; cap integer; moment timestamptz; code_candidate text; bytes bytea; alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if p_shop is null or p_token is null or p_channel is null or p_channel not in ('pickup','delivery') then raise exception 'Invalid reservation'; end if;
  perform pg_advisory_xact_lock(hashtext('delivery-cap:' || p_shop));
  v := public.wallet_reservation_view(p_shop,p_token);
  if v is not null then return v; end if;
  if not public.wallet_checkout_enabled() or not public.captcha_enabled() then raise exception 'Vodafone Cash is not available'; end if;
  cap := coalesce((select nullif(btrim(s.value),'')::integer from public.platform_settings s
                  where s.key='delivery_orders_per_hour'),20);
  if cap>0 and (select count(*) from public.orders o where o.shop_id=p_shop and o.channel in ('pickup','delivery')
      and o.created_at>now()-interval '1 hour') + (select count(*) from wallet_private.wallet_reservations r
      where r.shop_id=p_shop and r.order_id is null and r.created_at>now()-interval '1 hour') >=cap
    then raise exception 'This shop has too many delivery orders right now, please try again shortly'; end if;
  v:=public.validate_online_order(p_shop,p_items,p_name,p_phone,p_address,p_area,'vodafone_cash',p_location,p_requested,p_channel,null,true);
  if regexp_replace(coalesce(v->>'shop_phone',''),'[^0-9+]','','g') !~ '^\+?[0-9]{7,15}$'
     or not coalesce(public.normalize_egyptian_mobile(v->>'recipient') ~ '^01[0125][0-9]{8}$',false)
    then raise exception 'Vodafone Cash is not available'; end if;
  v := jsonb_set(v,'{recipient}',to_jsonb(public.normalize_egyptian_mobile(v->>'recipient')));
  moment:=clock_timestamp();
  loop
    bytes := gen_random_bytes(6);
    code_candidate := '';
    for i in 0..5 loop
      code_candidate := code_candidate || substr(alphabet, 1 + get_byte(bytes,i) % length(alphabet), 1);
    end loop;
    insert into wallet_private.wallet_reservations(token_hash,shop_id,code,phone,channel,snapshot,requested_for,created_at,pay_by,recover_by)
    values(digest(p_token::text,'sha256'),p_shop,code_candidate,v->>'phone',p_channel,v,p_requested,moment,moment+interval '15 minutes',moment+interval '30 days')
    on conflict (shop_id,code) do nothing;
    exit when found;
  end loop;
  return public.wallet_reservation_view(p_shop,p_token);
end;
$$;
revoke all on function public.reserve_wallet_order(text,uuid,jsonb,text,text,text,text,jsonb,timestamptz,text) from public,anon,authenticated;
grant execute on function public.reserve_wallet_order(text,uuid,jsonb,text,text,text,text,jsonb,timestamptz,text) to service_role;

create function public.submit_wallet_receipt(p_shop text,p_token uuid,p_type text,p_base64 text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, extensions as $$
declare r wallet_private.wallet_reservations; b bytea; id uuid;
begin
  select * into r from wallet_private.wallet_reservations w where w.shop_id=p_shop
    and w.token_hash=digest(p_token::text,'sha256') for update;
  if not found then raise exception 'Reservation not found'; end if;
  if r.receipt is not null then return public.wallet_reservation_view(p_shop,p_token); end if;
  if r.recover_by<=clock_timestamp() then raise exception 'Receipt recovery ended'; end if;
  -- Read only fixed image formats. Cap input before decoding; the row and receipt commit together.
  if p_type is null or p_type not in ('image/png','image/jpeg','image/webp') or p_base64 is null or length(p_base64)>11184812
    then raise exception 'Invalid receipt image'; end if;
  b:=decode(p_base64,'base64');
  if octet_length(b)>8388608 or not coalesce(case p_type
    when 'image/png' then substring(b from 1 for 8)=decode('89504e470d0a1a0a','hex')
    when 'image/jpeg' then substring(b from 1 for 3)=decode('ffd8ff','hex')
    when 'image/webp' then substring(b from 1 for 4)=convert_to('RIFF','UTF8') and substring(b from 9 for 4)=convert_to('WEBP','UTF8') end,false)
    then raise exception 'Invalid receipt image'; end if;
  update wallet_private.wallet_reservations set receipt=b,receipt_type=p_type,received_at=clock_timestamp() where token_hash=r.token_hash;
  -- Do not make a kitchen ticket when the shop cannot serve or a scheduled slot has passed.
  -- Keep the receipt visible to the owner even if a concurrent state change refuses insertion.
  if public.shop_is_serving(p_shop) and (r.requested_for is null or r.requested_for>clock_timestamp()) then
    begin
      id:=gen_random_uuid();
      update wallet_private.wallet_reservations set order_id=id where token_hash=r.token_hash;
      perform public.write_online_order(id,p_shop,r.channel,r.requested_for,'vodafone_cash',r.snapshot);
    exception when others then
      raise warning 'Wallet conversion deferred for reference % (%).',r.reference,sqlstate;
    end;
  end if;
  return public.wallet_reservation_view(p_shop,p_token);
end;
$$;
revoke all on function public.submit_wallet_receipt(text,uuid,text,text) from public;
grant execute on function public.submit_wallet_receipt(text,uuid,text,text) to anon,authenticated;

create function public.shop_wallet_receipts(p_shop text,p_orders uuid[] default '{}', p_code text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
begin
  if not public.shop_is_serving(p_shop) then raise exception 'Shop is not serving'; end if;
  if not exists(select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid()
    and m.role in ('owner','admin')) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(x) from (select reference,code,order_id,received_at>=pay_by as late,
      (snapshot->>'subtotal')::numeric+(snapshot->>'fee')::numeric as total,phone
    from wallet_private.wallet_reservations where shop_id=p_shop and receipt is not null and
      ((p_code is not null and code=upper(btrim(p_code))) or (p_code is null and ((order_id is null and resolved_at is null) or order_id=any(p_orders[1:200])))) order by received_at desc limit 250) x),'[]'::jsonb);
end;
$$;
create function public.shop_wallet_receipt(p_shop text,p_reference uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
begin
  if not public.shop_is_serving(p_shop) then raise exception 'Shop is not serving'; end if;
  if not exists(select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid()
    and m.role in ('owner','admin')) then raise exception 'Not allowed'; end if;
  return (select jsonb_build_object('mime',receipt_type,'image',encode(receipt,'base64'))
    from wallet_private.wallet_reservations where shop_id=p_shop and reference=p_reference and receipt is not null);
end;
$$;
create function public.resolve_wallet_receipt(p_shop text,p_reference uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
begin
  if not public.shop_is_serving(p_shop) then raise exception 'Shop is not serving'; end if;
  if not exists(select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid()
    and m.role in ('owner','admin')) then raise exception 'Not allowed'; end if;
  update wallet_private.wallet_reservations set resolved_at=now() where shop_id=p_shop and reference=p_reference
    and receipt is not null and order_id is null and resolved_at is null;
end;
$$;
revoke all on function public.shop_wallet_receipts(text,uuid[],text),public.shop_wallet_receipt(text,uuid),public.resolve_wallet_receipt(text,uuid) from public,anon;
grant execute on function public.shop_wallet_receipts(text,uuid[],text),public.shop_wallet_receipt(text,uuid),public.resolve_wallet_receipt(text,uuid) to authenticated;

-- The only extra read available during suspension. Neither the shop slug nor the
-- reference confers permission; both checks happen inside the database on each call.
create function public.suspended_shop_wallet_receipts(p_shop text, p_reference uuid default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
begin
  if public.shop_serving_state(p_shop) is distinct from 'suspended' or not exists (
    select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid() and m.role='owner'
  ) then raise exception 'Not allowed'; end if;
  if p_reference is not null then
    return (select jsonb_build_object('mime',receipt_type,'image',encode(receipt,'base64'))
      from wallet_private.wallet_reservations where shop_id=p_shop and reference=p_reference
        and receipt is not null and order_id is null and resolved_at is null);
  end if;
  return coalesce((select jsonb_agg(x order by x.received_at desc) from (
    select reference, code, received_at, received_at>=pay_by as late, phone,
      (snapshot->>'subtotal')::numeric+(snapshot->>'fee')::numeric as total, snapshot->>'currency' as currency
    from wallet_private.wallet_reservations where shop_id=p_shop and receipt is not null
      and order_id is null and resolved_at is null and (p_code is null or code=upper(btrim(p_code))) order by received_at desc limit 250
  ) x),'[]'::jsonb);
end;
$$;
revoke all on function public.suspended_shop_wallet_receipts(text,uuid,text) from public,anon,service_role;
grant execute on function public.suspended_shop_wallet_receipts(text,uuid,text) to authenticated;

-- Expired reservations drop out of capacity immediately; preserve proof recovery for 30 days.
-- No separate object is ever created, so deletion cannot strand an abandoned upload.
select cron.schedule('expire-unpaid-wallet-reservations','13 3 * * *',
  $$delete from wallet_private.wallet_reservations where receipt is null and recover_by<=now()$$);
