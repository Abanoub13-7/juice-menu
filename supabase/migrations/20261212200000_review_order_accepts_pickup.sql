-- 20261212200000_review_order_accepts_pickup.sql
--
-- A pickup order could be listed on «مراجعة طلبات الأونلاين» and then refused when the
-- owner pressed «تأكيد»: the update inside review_order still required channel = 'delivery',
-- so a pickup order matched no row, the function found nothing and raised «This order is
-- not waiting for review». The console showed its generic «تعذر تأكيد الطلب» and the order
-- stayed in 'new'.
--
-- The predicate now accepts both online channels. Everything else is unchanged: the same
-- signature, the same authentication check, the same shop guard, the same 'new' status
-- requirement, the same delivery_confirmed and reviewed_at behaviour, and the same error
-- text when the order really is not waiting.

CREATE OR REPLACE FUNCTION public.review_order(p_order_id uuid, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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
         -- Approving is the confirmation: the owner has seen the address and the fee, so
         -- the order may reach the kitchen. Without this a real delivery order arrives
         -- unconfirmed and the confirm button is refused by the delivery gate.
         delivery_confirmed = case when p_approve then true else o.delivery_confirmed end,
         reviewed_at = now(),
         cancel_reason = case when p_approve then null else reason end,
         cancelled_at = case when p_approve then null else now() end,
         updated_at = now()
   where o.id = p_order_id
     and o.channel in ('delivery', 'pickup')
     and o.status = 'new';

  if not found then
    raise exception 'This order is not waiting for review';
  end if;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;
