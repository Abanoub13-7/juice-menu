-- Rollback for 20261206210000_driver_delivery_links.sql
-- Removes the driver-link feature completely: the driver-side and owner-side
-- functions, the three tables, and the delivered_at column. Restores
-- advance_order_status to the version that shipped in 8307ce8.

drop function if exists public.driver_link_delivered(text);
drop function if exists public.driver_link_start(text);
drop function if exists public.driver_link_view(text);
drop function if exists public.driver_link_state(uuid);
drop function if exists public.revoke_driver_link(uuid);
drop function if exists public.create_driver_link(uuid);
drop function if exists public.driver_link_lookup(text);
drop function if exists public.driver_throttle(text);
drop function if exists public.driver_token_hash(text);

drop table if exists public.order_driver_events;
drop table if exists public.order_driver_throttle;
drop table if exists public.order_driver_links;

alter table public.orders drop column if exists delivered_at;

create or replace function public.advance_order_status(p_order_id uuid, p_new_status text)
returns orders
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  changed public.orders;
  order_shop text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_new_status = 'cancelled' then
    raise exception 'Cancelling an order goes through cancel_order, with a reason';
  end if;

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- Any member of this shop may move an order forward, and the platform owner may too.
  perform public.assert_shop_member(order_shop, array['owner','admin','barista']);

  update public.orders o
     set status = p_new_status,
         updated_at = now()
   where o.id = p_order_id;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$
