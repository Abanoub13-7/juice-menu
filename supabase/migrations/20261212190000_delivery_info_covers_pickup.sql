-- 20261212190000_delivery_info_covers_pickup.sql
--
-- A pickup order is an order the customer placed, and the console shows it in the same
-- queue as a delivery. The details behind that card came from this function, which ended
-- with `and o.channel = 'delivery'` - so a pickup order had no details row at all, and
-- its card showed «بدون اسم» with no phone number.
--
-- The function now hands back the details of every online order: delivery and pickup.
-- A pickup order has no address, no area, no fee and no pin, and those columns are
-- already null on its row, so it comes back with nulls there instead of being dropped.
-- Table orders still do not appear: their channel is null, and the queue does not ask
-- about them.
--
-- Nothing else moves. Same signature, so the current caller keeps working untouched;
-- same authentication check, same per-shop membership guard on every shop named in the
-- request, same two-hundred-order ceiling, same grants.

CREATE OR REPLACE FUNCTION public.list_order_delivery_info(p_order_ids uuid[])
 RETURNS TABLE(id uuid, channel text, customer_name text, customer_phone text, customer_address text, delivery_area text, delivery_fee numeric, delivery_distance_km numeric, payment_method text, delivery_confirmed boolean, customer_location jsonb, requested_for timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  s text;
begin
  -- The console reads these details for the orders it already shows. The orders table
  -- itself is closed to shop accounts, so this hands back only these columns of the shop
  -- the caller belongs to, and nothing at all to anyone else.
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
       and o.channel in ('delivery', 'pickup');
end;
$function$
;

grant execute on function public.list_order_delivery_info(uuid[]) to authenticated;
revoke all on function public.list_order_delivery_info(uuid[]) from public, anon;
