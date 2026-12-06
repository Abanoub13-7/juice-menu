-- The cashier is the shop owner and the platform owner, as usual.
--
-- Both functions hand-rolled a shop_members check, so a platform admin who is not
-- a member of that particular shop could see the queue (the read functions already
-- allow platform admins through assert_shop_member) but could not confirm, cancel
-- or move a single order. They now use the same helper, which returns early for a
-- platform admin and still keeps the barista out of the review decision.
create or replace function public.review_order(p_order_id uuid, p_approve boolean, p_reason text default null)
returns public.orders
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  changed public.orders;
  reason text;
  order_shop text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- The shop's owner or admin, or the platform owner inside any shop.
  perform public.assert_shop_member(order_shop, array['owner','admin']);

  reason := nullif(btrim(coalesce(p_reason, '')), '');
  if not p_approve and reason is null then
    raise exception 'A reason is required to cancel';
  end if;

  update public.orders o
     set status = case when p_approve then 'preparing' else 'cancelled' end,
         reviewed_at = now(),
         cancel_reason = case when p_approve then null else reason end,
         cancelled_at = case when p_approve then null else now() end,
         updated_at = now()
   where o.id = p_order_id
     and o.channel = 'delivery'
     and o.status = 'new';

  if not found then
    raise exception 'This order is not waiting for review';
  end if;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;

create or replace function public.advance_order_status(p_order_id uuid, p_new_status text)
returns public.orders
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

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- Any member of this shop may move an order, and the platform owner may too.
  perform public.assert_shop_member(order_shop, array['owner','admin','barista']);

  update public.orders o
     set status = p_new_status,
         updated_at = now()
   where o.id = p_order_id;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;
