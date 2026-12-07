-- Rollback for 20261207200000_subscription_plans_and_payments.sql
--
-- Removes the plans, the payment requests and the platform confirmation, puts the shop
-- status constraint back to active / suspended, and puts the nightly suspension back the
-- way it was. A shop that is 'expired' goes back to 'active': it was never closed, so
-- nothing needs reopening.
--
-- pg_cron stays installed: only this one job changes.

-- A. no shop keeps a state the old constraint does not allow
update public.shops set subscription_status = 'active' where subscription_status = 'expired';
alter table public.shops drop constraint if exists shops_subscription_status_check;
alter table public.shops add constraint shops_subscription_status_check
  check (subscription_status in ('active', 'suspended'));

-- B. the nightly job goes back to suspending overdue shops
select cron.unschedule('shop-subscription-expire')
 where exists (select 1 from cron.job where jobname = 'shop-subscription-expire');
drop function if exists public.shop_subscription_expire_overdue();

create or replace function public.shop_subscription_suspend_overdue()
returns table (shop_id text, due_on date)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  r record;
begin
  for r in
    select s.id, s.subscription_due_on
      from public.shops s
     where s.subscription_status = 'active'
       and s.subscription_due_on is not null
       and s.subscription_due_on + coalesce(s.subscription_grace_days, 0) < v_today
     for update
  loop
    update public.shops
       set subscription_status = 'suspended',
           subscription_changed_at = now(),
           subscription_changed_by = null,
           subscription_note = null
     where id = r.id;

    insert into public.shop_subscription_events
      (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on)
    values
      (r.id, 'suspended', 'active', null, null, null, 'auto_due', r.subscription_due_on);

    shop_id := r.id;
    due_on := r.subscription_due_on;
    return next;
  end loop;
end;
$function$;

revoke all on function public.shop_subscription_suspend_overdue() from public, anon, authenticated;
grant execute on function public.shop_subscription_suspend_overdue() to service_role;

select cron.schedule(
  'shop-subscription-overdue',
  '5 22 * * *',
  $job$select public.shop_subscription_suspend_overdue()$job$
);

-- C. the order trigger refuses anything that is not active again
create or replace function public.orders_refuse_suspended_shop()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_status text;
begin
  select s.subscription_status into v_status from public.shops s where s.id = new.shop_id;

  if v_status is distinct from 'active' then
    raise exception 'shop_suspended'
      using errcode = '23514',
            hint = 'اشتراك المحل موقوف: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  return new;
end;
$function$;

drop trigger if exists orders_refuse_suspended_shop on public.orders;
create trigger orders_refuse_suspended_shop
  before insert on public.orders
  for each row execute function public.orders_refuse_suspended_shop();

-- D. the functions this migration added go away
drop function if exists public.shop_billing_overview(text);
drop function if exists public.shop_cancel_subscription_request(bigint);
drop function if exists public.shop_request_subscription(text, text, text, text, text);
drop function if exists public.platform_pending_payments();
drop function if exists public.platform_confirm_payment(bigint, date);
drop function if exists public.platform_reject_payment(bigint, text);
drop function if exists public.platform_save_payment_channel(text, text, text, text, text, boolean);
drop function if exists public.platform_payment_channels();
drop function if exists public.platform_save_subscription_plan(text, text, integer, numeric, numeric, text, boolean, integer);
drop function if exists public.platform_subscription_plans();
drop function if exists public.shop_next_due_date(date, integer);

-- E. the readers go back to the shape the shipped UI before this migration expects
drop function if exists public.platform_mark_shop_paid(text, date, text);
create or replace function public.platform_mark_shop_paid(p_shop_id text, p_paid_on date default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous_status text;
  v_previous_due date;
  v_paid date := coalesce(p_paid_on, (now() at time zone 'Africa/Cairo')::date);
  v_next date;
  v_email text;
begin
  perform public.assert_platform_admin();

  select s.subscription_status, s.subscription_due_on
    into v_previous_status, v_previous_due
    from public.shops s
   where s.id = p_shop_id
     for update;

  if v_previous_status is null then
    raise exception 'shop_not_found';
  end if;

  v_next := public.shop_next_due_date(greatest(coalesce(v_previous_due, v_paid), v_paid));

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = 'active',
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = null,
         subscription_due_on = v_next
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on)
  values
    (p_shop_id, 'active', v_previous_status, null, auth.uid(), v_email, 'payment', v_next);

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', 'active',
    'previous_status', v_previous_status,
    'previous_due_on', v_previous_due,
    'paid_on', v_paid,
    'due_on', v_next,
    'changed_by_email', v_email
  );
end;
$function$;

revoke all on function public.platform_mark_shop_paid(text, date) from public, anon;
grant execute on function public.platform_mark_shop_paid(text, date) to authenticated, service_role;

drop function if exists public.platform_set_shop_subscription(text, text, text);
create or replace function public.platform_set_shop_subscription(p_shop_id text, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_email text;
begin
  perform public.assert_platform_admin();

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'bad_status' using hint = 'active or suspended';
  end if;

  select s.subscription_status into v_previous
    from public.shops s where s.id = p_shop_id
    for update;

  if v_previous is null then
    raise exception 'shop_not_found';
  end if;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = p_status,
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = v_note
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason)
  values
    (p_shop_id, p_status, v_previous, v_note, auth.uid(), v_email, 'manual');

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', p_status,
    'previous_status', v_previous,
    'changed_at', now(),
    'changed_by_email', v_email
  );
end;
$function$;

revoke all on function public.platform_set_shop_subscription(text, text, text) from public, anon;
grant execute on function public.platform_set_shop_subscription(text, text, text) to authenticated, service_role;

drop function if exists public.platform_shop_subscription_state();
create function public.platform_shop_subscription_state()
returns table (
  shop_id text,
  status text,
  changed_at timestamptz,
  changed_by_email text,
  note text,
  due_on date,
  grace_days integer,
  last_reason text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id,
           s.subscription_status,
           s.subscription_changed_at,
           (select u.email::text from auth.users u where u.id = s.subscription_changed_by),
           s.subscription_note,
           s.subscription_due_on,
           s.subscription_grace_days,
           (select e.reason from public.shop_subscription_events e
             where e.shop_id = s.id order by e.changed_at desc, e.id desc limit 1)
      from public.shops s
     order by s.id;
end;
$function$;

revoke all on function public.platform_shop_subscription_state() from public, anon;
grant execute on function public.platform_shop_subscription_state() to authenticated, service_role;

drop function if exists public.platform_shop_subscription_history(text);
create function public.platform_shop_subscription_history(p_shop_id text)
returns table (
  status text,
  previous_status text,
  note text,
  changed_by_email text,
  changed_at timestamptz,
  reason text,
  due_on date
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select e.status, e.previous_status, e.note, e.changed_by_email, e.changed_at, e.reason, e.due_on
      from public.shop_subscription_events e
     where e.shop_id = p_shop_id
     order by e.changed_at desc, e.id desc
     limit 50;
end;
$function$;

revoke all on function public.platform_shop_subscription_history(text) from public, anon;
grant execute on function public.platform_shop_subscription_history(text) to authenticated, service_role;

-- F. the columns and tables this migration added go away
alter table public.shop_subscription_events drop column if exists payment_id;
alter table public.shop_subscription_events drop column if exists amount_egp;
alter table public.shop_subscription_events drop column if exists plan_code;

drop table if exists public.shop_subscription_payments;
drop table if exists public.platform_payment_channels;
drop table if exists public.subscription_plans;
