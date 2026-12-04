-- 20261204260000_shop_subscription_monthly.sql
--
-- Monthly subscription billing on top of the state shipped in 20261204250000.
--
-- Additive, plus three of my own functions rewritten in this same transaction (two of them
-- dropped and recreated to carry new columns). Nothing else reads them.
--
-- What it adds:
--   * shops.subscription_due_on: the next payment date, one calendar month at a time;
--   * shops.subscription_grace_days: days after the due date a shop stays open, default 1
--     (the owner's decision: one day of grace, with a warning on the board before it stops);
--   * the history records why a change happened ('manual' | 'payment' | 'auto_due') and the
--     due date at that moment;
--   * platform_mark_shop_paid(): records a payment, reactivates the shop, moves the due date
--     one month forward with month-end clamping (31 Jan -> 28 Feb);
--   * get_shop_billing(): the shop's own billing state for its staff board, so the board can
--     warn the owner before the subscription stops. Staff only, never the customer page;
--   * shop_subscription_suspend_overdue(): suspends every active shop whose due date plus its
--     grace days has passed. The whole due day and the grace day stay open, so a shop due on
--     the 15th with one day of grace is suspended on the 17th. A pg_cron job runs it just
--     after midnight Cairo.

-- A. the billing cycle on the shop
alter table public.shops add column if not exists subscription_due_on date;
alter table public.shops add column if not exists subscription_grace_days integer not null default 1;

alter table public.shops drop constraint if exists shops_subscription_grace_days_check;
alter table public.shops add constraint shops_subscription_grace_days_check
  check (subscription_grace_days between 0 and 90);

-- B. the history says why, and what the due date was
alter table public.shop_subscription_events add column if not exists reason text;
alter table public.shop_subscription_events add column if not exists due_on date;

alter table public.shop_subscription_events drop constraint if exists shop_subscription_events_reason_check;
alter table public.shop_subscription_events add constraint shop_subscription_events_reason_check
  check (reason is null or reason in ('manual', 'payment', 'auto_due'));

-- C. one calendar month later, clamped to the end of the month (31 Jan -> 28 Feb)
create or replace function public.shop_next_due_date(p_from date)
returns date
language sql
immutable
as $function$
  select (p_from + interval '1 month')::date;
$function$;

-- D. record a payment: reactivate, move the due date one month on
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

  -- a payment never shortens a period that is still running: the new month starts from
  -- whichever is later, the date it was paid or the due date the shop already had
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

-- E. the nightly run: suspend every active shop whose due date has passed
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
       -- the whole due day and every grace day stay open: due on the 15th with one day of
       -- grace means the shop runs through the 16th and is suspended on the 17th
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

-- F. the manual switch now says so in the history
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

-- G. the two readers carry the new columns (dropped and recreated in this transaction)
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

-- H. the shop's own board reads its billing state, so it can warn the owner before it stops.
-- Staff of that shop only (or the platform admin), so a customer never sees the billing date.
create or replace function public.get_shop_billing(p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_id text;
  v_status text;
  v_due date;
  v_grace integer;
begin
  select s.id, s.subscription_status, s.subscription_due_on, s.subscription_grace_days
    into v_id, v_status, v_due, v_grace
    from public.shops s
   where s.id = p_shop_id;

  if v_id is null then
    raise exception 'shop_not_found';
  end if;

  perform public.assert_shop_member(v_id);

  return jsonb_build_object(
    'shop_id', v_id,
    'status', v_status,
    'due_on', v_due,
    'grace_days', coalesce(v_grace, 0)
  );
end;
$function$;

revoke all on function public.get_shop_billing(text) from public, anon;
grant execute on function public.get_shop_billing(text) to authenticated, service_role;

-- I. run it every night just after midnight in Cairo (22:05 UTC in winter, 01:05 in summer)
create extension if not exists pg_cron;

do $block$
begin
  if exists (select 1 from cron.job where jobname = 'shop-subscription-overdue') then
    perform cron.unschedule('shop-subscription-overdue');
  end if;
end;
$block$;

select cron.schedule(
  'shop-subscription-overdue',
  '5 22 * * *',
  $job$select public.shop_subscription_suspend_overdue()$job$
);
