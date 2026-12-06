-- Three holes in the order state machine, found by walking an order through every
-- state against the database instead of the screen.
--
-- 1. A cancellation was allowed from any state, including a completed or a
--    delivered order, so history and the day's revenue could be rewritten after
--    the fact. Cancel is now only possible while the order is still live.
-- 2. advance_order_status could cancel: any member, no reason, no timestamp. A
--    barista could cancel an order with nothing recorded. Cancelling now has its
--    own function, owner and admin only, with a reason that is stored.
-- 3. Nothing said out loud that advance_order_status must not be used to cancel,
--    so the refusal now names the right call.

CREATE OR REPLACE FUNCTION public.enforce_status_progression()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  seq text[];
  old_idx int;
  new_idx int;
  live_states text[] := array['new', 'preparing', 'ready', 'on_the_way'];
begin
  if old.status = new.status then
    return new;
  end if;
  -- An order that is finished or already cancelled is history: it cannot be
  -- cancelled again, and it cannot leave the state it ended in.
  if new.status = 'cancelled' then
    if not (old.status = any (live_states)) then
      raise exception 'Invalid status transition: % -> cancelled', old.status;
    end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.cancel_order(p_order_id uuid, p_reason text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  changed public.orders;
  order_shop text;
  reason text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- Turning an order away is the owner's call, exactly like reviewing one.
  perform public.assert_shop_member(order_shop, array['owner','admin']);

  reason := nullif(btrim(coalesce(p_reason, '')), '');
  if reason is null or char_length(reason) < 3 then
    raise exception 'A reason is required to cancel';
  end if;

  update public.orders o
     set status = 'cancelled',
         cancel_reason = reason,
         cancelled_at = now(),
         reviewed_at = coalesce(o.reviewed_at, now()),
         updated_at = now()
   where o.id = p_order_id
     and o.status in ('new', 'preparing', 'ready', 'on_the_way');

  if not found then
    raise exception 'This order can no longer be cancelled';
  end if;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;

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
$function$;
