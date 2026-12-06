-- Rollback for 20261206200000_order_state_guards.
-- Puts the progression trigger and advance_order_status back to their previous
-- definitions, and drops the cancel_order function added by the migration.
-- Running this re-opens the holes it closed: cancellation from any state, and
-- advance_order_status as a cancel path for any member.
CREATE OR REPLACE FUNCTION public.enforce_status_progression()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  seq text[];
  old_idx int;
  new_idx int;
begin
  if old.status = new.status then
    return new;
  end if;
  if new.status = 'cancelled' then
    return new;
  end if;
  seq := case when new.channel = 'delivery'
    then array['new', 'preparing', 'ready', 'on_the_way', 'delivered']
    else array['new', 'preparing', 'ready', 'completed']
  end;
  old_idx := array_position(seq, old.status);
  new_idx := array_position(seq, new.status);
  if new_idx is null or old_idx is null or new_idx <> old_idx + 1 then
    raise exception 'Invalid status transition: % -> %', old.status, new.status;
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.advance_order_status(p_order_id uuid, p_new_status text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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
$function$
;

DROP FUNCTION IF EXISTS public.cancel_order(uuid, text);
