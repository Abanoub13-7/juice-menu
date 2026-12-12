-- A card on the board carries the status it was drawn with, and the move it asks for is
-- only valid while that is still the order's real status. Without this the function took
-- any target status from the caller and relied on a trigger for the step check, so a card
-- left open on another screen could move an order the person was not looking at.
--
-- The expected status is optional so older calls still work, but the app always sends it.

create or replace function public.advance_order_status(p_order_id uuid, p_new_status text, p_expected_status text default null)
returns public.orders
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  changed public.orders;
  order_shop text;
  order_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select o.shop_id, o.status into order_shop, order_status from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- Any member of this shop may move an order, and the platform owner may too.
  perform public.assert_shop_member(order_shop, array['owner','admin','barista']);

  if p_expected_status is not null and order_status <> p_expected_status then
    raise exception 'This order changed on another screen: it is now %', order_status;
  end if;

  update public.orders o
     set status = p_new_status,
         updated_at = now()
   where o.id = p_order_id;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;

revoke all on function public.advance_order_status(uuid, text, text) from public, anon;
grant execute on function public.advance_order_status(uuid, text, text) to authenticated;
