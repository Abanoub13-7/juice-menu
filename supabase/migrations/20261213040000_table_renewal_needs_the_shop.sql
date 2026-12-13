-- A printed link cannot renew a visit by itself: the phone has to be at the shop.
--
-- The card on the table is a permanent key, so after the hour the same link opened at home
-- started a new visit and the shop paid for an order nobody at that table made. A renewal
-- now carries the guest's position and the database compares it with the shop's own point
-- (the same haversine the delivery path uses) and only opens the next visit within 150m.
-- A first scan asks for nothing: only the renewal does, so an ordinary guest is never
-- prompted. Refused renewals say why, and the way back in is staff opening the table.

create or replace function public.open_table_session_by_token(
  p_token uuid,
  p_lat numeric default null,
  p_lng numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  table_row public.shop_tables;
  shop_row public.shops;
  existing public.table_sessions;
  stamped public.table_sessions;
  distance_km numeric;
begin
  if p_token is null then raise exception 'Unknown table'; end if;
  select * into table_row from public.shop_tables t where t.access_token = p_token limit 1;
  if table_row.table_number is null then raise exception 'Unknown table'; end if;
  select * into shop_row from public.shops s where s.id = table_row.shop_id;
  if shop_row.id is null or not shop_row.is_active then
    raise exception 'Unknown or inactive shop';
  end if;

  -- A scan may only join a visit staff already opened.
  select * into existing
    from public.table_sessions s
   where s.shop_id = table_row.shop_id and s.table_number = table_row.table_number and s.status = 'open'
   order by s.opened_at desc
   limit 1;
  if not found then raise exception 'Table is closed:%', table_row.table_number; end if;

  if existing.expires_at is not null and existing.expires_at <= now() then
    -- The hour is over. The link alone may not renew it: the phone has to be here.
    if p_lat is null or p_lng is null then
      raise exception 'Table session expired: no position';
    end if;
    if shop_row.latitude is null or shop_row.longitude is null then
      -- A shop with no point of its own cannot be checked, and guessing in the guest's
      -- favour is what this whole rule exists to stop.
      raise exception 'Table session expired: shop has no location';
    end if;
    distance_km := 6371 * 2 * asin(sqrt(
      power(sin(radians((p_lat - shop_row.latitude) / 2)), 2)
      + cos(radians(shop_row.latitude)) * cos(radians(p_lat))
        * power(sin(radians((p_lng - shop_row.longitude) / 2)), 2)
    ));
    if distance_km > 0.15 then
      raise exception 'Table session expired: outside the shop';
    end if;
    -- At the shop: the visit that ran out is closed and this scan starts the next one.
    update public.table_sessions
       set status = 'closed', closed_at = now()
     where id = existing.id;
    insert into public.table_sessions (shop_id, table_number, scanned_at, expires_at)
    values (table_row.shop_id, table_row.table_number, now(), now() + interval '1 hour')
    returning * into stamped;
    return jsonb_build_object(
      'session_id', stamped.id,
      'shop_id', table_row.shop_id,
      'table_number', table_row.table_number,
      'opened_at', stamped.opened_at,
      'scanned_at', stamped.scanned_at,
      'expires_at', stamped.expires_at,
      'renewed', true
    );
  end if;

  update public.table_sessions
     set scanned_at = coalesce(scanned_at, now()),
         expires_at = coalesce(expires_at, coalesce(scanned_at, now()) + interval '1 hour')
   where id = existing.id
  returning * into stamped;

  return jsonb_build_object(
    'session_id', stamped.id,
    'shop_id', table_row.shop_id,
    'table_number', table_row.table_number,
    'opened_at', stamped.opened_at,
    'scanned_at', stamped.scanned_at,
    'expires_at', stamped.expires_at,
    'renewed', false
  );
end;
$function$;
