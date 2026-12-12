-- Money and history must not be deletable by accident.
--
-- Deleting an order used to take everything with it: the status events cascade, and the
-- refund record went too, so a shop could erase the proof of who moved an order and the
-- record of money it still owed a guest. Both now survive the order.
--
-- ON DELETE SET NULL, not RESTRICT: the console's delete is a bare delete on the order
-- and relies on the foreign keys to clear the children, so RESTRICT would make the
-- button throw. With SET NULL the delete still works and the evidence stays, which is
-- why each surviving row carries the shop, the display code, the statuses, the actor,
-- the time and - for money - the amount, the phone and the reason.
--
-- On top of that, one business rule: an order with an unpaid refund cannot be deleted at
-- all. That is not a cascade question, it is a money question.

alter table public.order_status_events add column if not exists display_code text;
alter table public.order_status_events alter column order_id drop not null;

do $do$
declare fk text;
begin
  select conname into fk from pg_constraint
   where conrelid = 'public.order_status_events'::regclass and contype = 'f'
     and confrelid = 'public.orders'::regclass;
  if fk is not null then
    execute format('alter table public.order_status_events drop constraint %I', fk);
  end if;
  alter table public.order_status_events
    add constraint order_status_events_order_fk foreign key (order_id)
    references public.orders(id) on delete set null;
end;
$do$;

-- The code is written on every event, so the history is readable and findable after the
-- order itself is gone.
create or replace function public.log_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if new.status is distinct from old.status then
    insert into public.order_status_events (order_id, shop_id, display_code, from_status, to_status, actor_user_id)
    values (new.id, new.shop_id, new.display_code, old.status, new.status, auth.uid());
  end if;
  return null;
end;
$$;
revoke all on function public.log_order_status_change() from public, anon, authenticated;

-- Existing rows get the code they can still be matched to.
update public.order_status_events e
   set display_code = o.display_code
  from public.orders o
 where e.display_code is null and e.order_id = o.id;

alter table public.order_refunds add column if not exists display_code text;
alter table public.order_refunds alter column order_id drop not null;

do $do$
declare fk text;
begin
  select conname into fk from pg_constraint
   where conrelid = 'public.order_refunds'::regclass and contype = 'f'
     and confrelid = 'public.orders'::regclass;
  if fk is not null then
    execute format('alter table public.order_refunds drop constraint %I', fk);
  end if;
  alter table public.order_refunds
    add constraint order_refunds_order_fk foreign key (order_id)
    references public.orders(id) on delete set null;
end;
$do$;

update public.order_refunds r
   set display_code = o.display_code
  from public.orders o
 where r.display_code is null and r.order_id = o.id;

-- One delete, refused while money is still owed.
create or replace function public.admin_delete_order(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare code text;
begin
  perform public.assert_platform_admin();
  if p_order_id is null then raise exception 'Order is required'; end if;
  if exists (select 1 from public.order_refunds r where r.order_id = p_order_id and r.refunded_at is null) then
    raise exception 'فيه فلوس لسه مستحقة تترد للعميل على الطلب ده. رجّعها وعلّم إنها اتردت قبل الحذف.';
  end if;
  -- The children keep their own copy of the code, so the history and any paid refund
  -- outlive the row being removed.
  update public.order_status_events e set display_code = o.display_code
    from public.orders o where e.order_id = o.id and o.id = p_order_id and e.display_code is null;
  update public.order_refunds r set display_code = o.display_code
    from public.orders o where r.order_id = o.id and o.id = p_order_id and r.display_code is null;
  delete from public.orders where id = p_order_id returning display_code into code;
  if code is null then raise exception 'Order not found'; end if;
  return code;
end;
$function$;

-- The bulk wipe follows the same rule: it never takes an order the shop still owes money
-- on, and it says how many it kept back.
create or replace function public.admin_delete_completed_orders(p_shop_id text DEFAULT 'alharam'::text)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare removed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  delete from public.orders o
   where o.shop_id = p_shop_id
     and o.status = 'completed'
     and not exists (select 1 from public.order_refunds r where r.order_id = o.id and r.refunded_at is null);
  get diagnostics removed = row_count;
  return removed;
end;
$function$;
