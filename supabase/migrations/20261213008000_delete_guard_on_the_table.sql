-- The rule belongs on the table, not in one function.
--
-- The unpaid-refund refusal lived only inside admin_delete_order, so a plain
-- `delete from public.orders` walked straight past it: a deployment check deleted an
-- order that still owed the guest 40 EGP, and the refund row only survived because of
-- ON DELETE SET NULL. A convention is not a guard.
--
-- This trigger sits in front of every delete of an order, whoever writes it: the RPC,
-- the bulk wipe, a shop deletion, or a hand-written statement by a future agent. It
-- refuses while money is owed, and it copies the display code onto the child rows first
-- so the surviving history and refund records can still be read after the order is gone.

create or replace function public.orders_guard_delete()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog', 'public'
as $function$
begin
  if exists (
    select 1 from public.order_refunds r
     where r.order_id = old.id and r.refunded_at is null
  ) then
    raise exception 'فيه فلوس لسه مستحقة تترد للعميل على الطلب ده. رجّعها وعلّم إنها اتردت قبل الحذف.';
  end if;

  update public.order_status_events
     set display_code = coalesce(display_code, old.display_code)
   where order_id = old.id;

  update public.order_refunds
     set display_code = coalesce(display_code, old.display_code)
   where order_id = old.id;

  return old;
end;
$function$;

revoke all on function public.orders_guard_delete() from public, anon, authenticated;

drop trigger if exists trg_orders_guard_delete on public.orders;
create trigger trg_orders_guard_delete
  before delete on public.orders
  for each row execute function public.orders_guard_delete();
