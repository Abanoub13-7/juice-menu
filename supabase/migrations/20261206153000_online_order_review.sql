-- Online orders are reviewed by the cashier before the kitchen sees them.
--
-- A delivery order already starts at 'new', and the board reads every order. From
-- here the board skips a delivery order that is still 'new', so it waits for the
-- cashier; confirming moves it to 'preparing' and the kitchen flow takes over.
-- The delivery channel also gets its own two last stages, and a cancelled order
-- keeps the reason it was cancelled with.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status = any (array['new','preparing','ready','on_the_way','delivered','completed','cancelled']));

alter table public.orders add column if not exists cancel_reason text;
alter table public.orders add column if not exists cancelled_at timestamptz;
alter table public.orders add column if not exists reviewed_at timestamptz;

-- The cashier's two decisions, in one place, so neither can be done by a browser
-- that is not signed in to this shop, and so an order that is not waiting for
-- review cannot be touched. Only the owner and the admin hold the cashier's seat.
create or replace function public.review_order(p_order_id uuid, p_approve boolean, p_reason text default null)
returns public.orders
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  changed public.orders;
  reason text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1
    from public.orders o
    join public.shop_members m on m.shop_id = o.shop_id
    where o.id = p_order_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin')
  ) then
    raise exception 'Order not found';
  end if;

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

grant execute on function public.review_order(uuid, boolean, text) to authenticated;
