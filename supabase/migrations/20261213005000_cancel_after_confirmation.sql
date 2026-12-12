-- An order the shop has already accepted can be cancelled.
--
-- Until now the only cancel was the cashier's decision on a pending order, so a
-- customer who rang to cancel after confirmation had no route: the walker had to mark
-- the order delivered to get it off the board, and it counted as revenue. This closes
-- that hole for the owner console and the board alike.
--
-- A wallet order that is cancelled puts the money back where it came from: the platform
-- cannot move a Vodafone Cash transfer by itself, so the cancellation records a refund
-- the owner owes, with the amount, the reference and the guest's number, in the same
-- statement that cancels the order. Nothing is deleted: the order row and its invoice
-- stay, with the reason and who cancelled it.

create table if not exists public.order_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  shop_id text not null,
  amount numeric(10,2) not null,
  method text not null,
  guest_phone text,
  reference text,
  reason text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  refunded_at timestamptz,
  refunded_by uuid,
  unique (order_id)
);
alter table public.order_refunds enable row level security;
revoke all on public.order_refunds from anon;
grant select on public.order_refunds to authenticated;

drop policy if exists order_refunds_staff_read on public.order_refunds;
create policy order_refunds_staff_read on public.order_refunds
  for select to authenticated
  using (public.is_shop_staff(shop_id));

create or replace function public.cancel_live_order(p_order_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'auth'
as $function$
declare
  o public.orders;
  v_reason text;
  v_refund public.order_refunds;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  -- The shop's own people, whatever their role: a barista cancelling an accepted order
  -- is normal, and the reason and the name are recorded. Permission is decided before
  -- the argument, so a stranger is told they are not allowed, not that a reason is missing.
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin', 'barista']);

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'A reason is required to cancel';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'The reason is too long';
  end if;

  if o.status = 'cancelled' then
    raise exception 'This order is already cancelled';
  end if;
  if o.status in ('delivered', 'completed') then
    raise exception 'A handed-over order cannot be cancelled';
  end if;

  update public.orders
     set status = 'cancelled',
         cancel_reason = v_reason,
         cancelled_at = now(),
         updated_at = now()
   where id = o.id;

  -- Money already sent goes back. The transfer is manual, so this records the debt in
  -- the same transaction: it can never be a cancelled order with the money kept.
  if o.payment_method = 'vodafone_cash' and o.channel in ('delivery', 'pickup') then
    insert into public.order_refunds (order_id, shop_id, amount, method, guest_phone, reference, reason, created_by)
    values (o.id, o.shop_id, o.total_amount, 'vodafone_cash', o.customer_phone, o.display_code, v_reason, auth.uid())
    on conflict (order_id) do nothing
    returning * into v_refund;
  end if;

  return jsonb_build_object(
    'id', o.id,
    'display_code', o.display_code,
    'status', 'cancelled',
    'refund_due', v_refund.id is not null,
    'refund_amount', v_refund.amount
  );
end;
$function$;

revoke all on function public.cancel_live_order(uuid, text) from public, anon;
grant execute on function public.cancel_live_order(uuid, text) to authenticated;

-- The owner marks the transfer returned once it is actually back with the guest.
create or replace function public.mark_order_refunded(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'auth'
as $function$
declare s text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select shop_id into s from public.order_refunds where order_id = p_order_id;
  if s is null then raise exception 'No refund is due on this order'; end if;
  perform public.assert_shop_member(s, array['owner', 'admin']);
  update public.order_refunds set refunded_at = now(), refunded_by = auth.uid()
   where order_id = p_order_id and refunded_at is null;
end;
$function$;

revoke all on function public.mark_order_refunded(uuid) from public, anon;
grant execute on function public.mark_order_refunded(uuid) to authenticated;

-- The guest's own page says the shop cancelled and how to reach them.
create or replace function public.list_order_refunds(p_order_ids uuid[])
returns table(order_id uuid, amount numeric, method text, refunded_at timestamptz)
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'auth'
as $function$
declare s text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_order_ids is null or array_length(p_order_ids, 1) is null then return; end if;
  if array_length(p_order_ids, 1) > 200 then raise exception 'Too many orders'; end if;
  for s in select distinct r.shop_id from public.order_refunds r where r.order_id = any(p_order_ids) loop
    perform public.assert_shop_member(s, array['owner', 'admin', 'barista']);
  end loop;
  return query
    select r.order_id, r.amount, r.method, r.refunded_at
      from public.order_refunds r where r.order_id = any(p_order_ids);
end;
$function$;

revoke all on function public.list_order_refunds(uuid[]) from public, anon;
grant execute on function public.list_order_refunds(uuid[]) to authenticated;
