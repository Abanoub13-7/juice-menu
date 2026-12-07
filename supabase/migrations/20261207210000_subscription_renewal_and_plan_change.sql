-- ---------------------------------------------------------------------------
-- Renewal and plan change.
--
-- A shop that is already on a plan must not be offered that plan again as a new
-- subscription. Its card becomes "your current plan" with a renew action, and
-- the other plan becomes an upgrade or a downgrade. Three things follow from
-- that and are all recorded on the payment row, because the platform owner
-- confirms the payment later and the period must not be recomputed from the
-- day he happens to tap confirm:
--
--   * new       — no plan on record: today .. today + months
--   * renewal   — same plan: current period end .. that date + months
--   * upgrade / — other plan: today .. today + months + the unused days left
--     downgrade   on the current plan, so no paid day is lost
--
-- Renewal only opens a configurable number of days before the end date (14 by
-- default, editable from the platform billing page), and stays open afterwards.
-- ---------------------------------------------------------------------------

-- 1. the platform owner's settings, starting with the renewal window ----------
create table if not exists public.platform_settings (
  key text primary key,
  value text not null,
  note_ar text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_email text
);

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;

insert into public.platform_settings (key, value, note_ar)
values ('subscription_renewal_window_days', '14', 'التجديد بيفتح قبل انتهاء الباقة بكام يوم')
on conflict (key) do nothing;

-- 2. what kind of change a payment is, and the period it buys -----------------
alter table public.shop_subscription_payments
  add column if not exists kind text not null default 'new',
  add column if not exists previous_plan_code text,
  add column if not exists previous_due_on date,
  add column if not exists carried_days integer not null default 0;

alter table public.shop_subscription_payments
  drop constraint if exists shop_subscription_payments_kind_check;
alter table public.shop_subscription_payments
  add constraint shop_subscription_payments_kind_check
  check (kind in ('new', 'renewal', 'upgrade', 'downgrade'));

alter table public.shop_subscription_events
  add column if not exists kind text;

alter table public.shop_subscription_events
  drop constraint if exists shop_subscription_events_kind_check;
alter table public.shop_subscription_events
  add constraint shop_subscription_events_kind_check
  check (kind is null or kind in ('new', 'renewal', 'upgrade', 'downgrade'));

-- 3. the window, read from the settings table with a safe fallback ------------
create or replace function public.subscription_renewal_window_days()
returns integer
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce((
    select greatest(least(
             coalesce(nullif(regexp_replace(ps.value, '[^0-9]', '', 'g'), '')::integer, 14),
             365), 0)
      from public.platform_settings ps
     where ps.key = 'subscription_renewal_window_days'
  ), 14);
$function$;

revoke all on function public.subscription_renewal_window_days() from public, anon;
grant execute on function public.subscription_renewal_window_days() to authenticated, service_role;

-- 4. the shop owner's page: what each plan means for this shop right now ------
create or replace function public.shop_billing_overview(p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_shop public.shops;
  v_pending jsonb;
  v_plan jsonb;
  v_days integer;
  v_window integer := public.subscription_renewal_window_days();
  v_current_code text;
  v_current_price numeric;
  v_opens_on date;
  v_renewal_open boolean;
begin
  select * into v_shop from public.shops s where s.id = p_shop_id;

  if v_shop.id is null then
    raise exception 'shop_not_found';
  end if;

  perform public.assert_shop_member(v_shop.id);

  v_days := case when v_shop.subscription_due_on is null then null
                 else (v_shop.subscription_due_on - v_today) end;

  select p.plan_code, p.amount_egp into v_current_code, v_current_price
    from public.shop_subscription_payments p
   where p.shop_id = v_shop.id and p.status = 'confirmed'
   order by p.decided_at desc nulls last, p.id desc
   limit 1;

  v_opens_on := case when v_shop.subscription_due_on is null then null
                     else v_shop.subscription_due_on - v_window end;

  v_renewal_open := case
    when v_current_code is null then false
    when v_shop.subscription_due_on is null then true
    else v_today >= v_opens_on
  end;

  select to_jsonb(x) into v_pending from (
    select p.id, p.plan_code, sp.name_ar as plan_name_ar, p.amount_egp, p.months,
           p.method, p.reference, p.note, p.status, p.requested_at,
           p.kind, p.carried_days, p.period_start, p.period_end
      from public.shop_subscription_payments p
      join public.subscription_plans sp on sp.code = p.plan_code
     where p.shop_id = v_shop.id and p.status = 'pending'
     limit 1
  ) x;

  select to_jsonb(x) into v_plan from (
    select p.plan_code as code, sp.name_ar, p.amount_egp, p.months,
           p.paid_on as period_start, p.period_end,
           p.kind, p.carried_days
      from public.shop_subscription_payments p
      join public.subscription_plans sp on sp.code = p.plan_code
     where p.shop_id = v_shop.id and p.status = 'confirmed'
     order by p.decided_at desc nulls last, p.id desc
     limit 1
  ) x;

  return jsonb_build_object(
    'shop_id', v_shop.id,
    'shop_name', v_shop.name_ar,
    'status', v_shop.subscription_status,
    'due_on', v_shop.subscription_due_on,
    'days_left', v_days,
    'grace_days', coalesce(v_shop.subscription_grace_days, 0),
    'current_plan_code', v_current_code,
    'renewal_window_days', v_window,
    'renewal_opens_on', v_opens_on,
    'renewal_open', v_renewal_open,
    'plan', v_plan,
    'pending', v_pending,
    'plans', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'code', sp.code,
                 'name_ar', sp.name_ar,
                 'name_en', sp.name_en,
                 'months', sp.months,
                 'price_egp', sp.price_egp,
                 'list_price_egp', sp.list_price_egp,
                 'offer_note_ar', sp.offer_note_ar,
                 'features_ar', sp.features_ar,
                 'current', (v_current_code is not null and sp.code = v_current_code),
                 'action', a.action,
                 'carried_days', a.carried_days,
                 'period_start', a.period_start,
                 'period_end', public.shop_next_due_date(a.period_start, sp.months) + a.carried_days)
               order by sp.sort_order, sp.price_egp)
        from public.subscription_plans sp
        cross join lateral (
          select case
                   when v_current_code is null then 'new'
                   when sp.code = v_current_code then 'renewal'
                   when sp.price_egp > coalesce(v_current_price, 0) then 'upgrade'
                   else 'downgrade'
                 end as action,
                 case when v_current_code is not null and sp.code = v_current_code
                        then coalesce(v_shop.subscription_due_on, v_today)
                      else v_today end as period_start,
                 case when v_current_code is not null and sp.code <> v_current_code
                        then greatest(coalesce(v_shop.subscription_due_on - v_today, 0), 0)
                      else 0 end as carried_days
        ) a
       where sp.is_active), '[]'::jsonb),
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object(
               'method', c.method,
               'label_ar', c.label_ar,
               'account', c.account,
               'holder', c.holder,
               'note_ar', c.note_ar)
             order by c.sort_order, c.method)
        from public.platform_payment_channels c
       where c.is_active), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'plan_code', p.plan_code,
               'plan_name_ar', sp.name_ar,
               'amount_egp', p.amount_egp,
               'months', p.months,
               'status', p.status,
               'method', p.method,
               'reference', p.reference,
               'kind', p.kind,
               'carried_days', p.carried_days,
               'period_start', p.period_start,
               'requested_at', p.requested_at,
               'decided_at', p.decided_at,
               'paid_on', p.paid_on,
               'period_end', p.period_end,
               'note', p.note)
             order by p.requested_at desc, p.id desc)
        from public.shop_subscription_payments p
        join public.subscription_plans sp on sp.code = p.plan_code
       where p.shop_id = v_shop.id), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'status', e.status,
               'previous_status', e.previous_status,
               'reason', e.reason,
               'note', e.note,
               'kind', e.kind,
               'plan_code', e.plan_code,
               'plan_name_ar', (select sp.name_ar from public.subscription_plans sp where sp.code = e.plan_code),
               'amount_egp', e.amount_egp,
               'due_on', e.due_on,
               'changed_at', e.changed_at,
               'changed_by_email', e.changed_by_email)
             order by e.changed_at desc, e.id desc)
        from (
          select * from public.shop_subscription_events
           where shop_id = v_shop.id
           order by changed_at desc, id desc
           limit 20
        ) e), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.shop_billing_overview(text) from public, anon;
grant execute on function public.shop_billing_overview(text) to authenticated, service_role;

-- 5. the shop owner asks: new, renewal, or a change of plan -------------------
create or replace function public.shop_request_subscription(
  p_shop_id text,
  p_plan_code text,
  p_method text default null,
  p_reference text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_plan public.subscription_plans;
  v_shop public.shops;
  v_id bigint;
  v_email text;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_window integer := public.subscription_renewal_window_days();
  v_current text;
  v_current_price numeric;
  v_current_due date;
  v_kind text;
  v_start date;
  v_end date;
  v_carried integer := 0;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  select * into v_shop from public.shops s where s.id = p_shop_id;
  if v_shop.id is null then
    raise exception 'shop_not_found';
  end if;

  select * into v_plan
    from public.subscription_plans
   where code = p_plan_code and is_active;

  if v_plan.code is null then
    raise exception 'plan_not_found' using hint = 'choose an active plan';
  end if;

  if p_method is not null and not exists (
    select 1 from public.platform_payment_channels c
     where c.method = p_method and c.is_active
  ) then
    raise exception 'bad_method';
  end if;

  select p.plan_code, p.amount_egp into v_current, v_current_price
    from public.shop_subscription_payments p
   where p.shop_id = p_shop_id and p.status = 'confirmed'
   order by p.decided_at desc nulls last, p.id desc
   limit 1;

  v_current_due := v_shop.subscription_due_on;

  if v_current is null then
    v_kind := 'new';
    v_start := v_today;
    v_end := public.shop_next_due_date(v_today, v_plan.months);
  elsif v_plan.code = v_current then
    if v_current_due is not null and v_today < (v_current_due - v_window) then
      raise exception 'renewal_not_open'
        using hint = to_char(v_current_due - v_window, 'YYYY-MM-DD');
    end if;
    v_kind := 'renewal';
    v_start := coalesce(v_current_due, v_today);
    v_end := public.shop_next_due_date(v_start, v_plan.months);
  else
    v_kind := case when v_plan.price_egp > coalesce(v_current_price, 0)
                   then 'upgrade' else 'downgrade' end;
    v_carried := greatest(coalesce(v_current_due - v_today, 0), 0);
    v_start := v_today;
    v_end := public.shop_next_due_date(v_today, v_plan.months) + v_carried;
  end if;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  -- the previous open request gives way to this one, so the platform never sees two
  update public.shop_subscription_payments
     set status = 'canceled',
         decided_by = auth.uid(),
         decided_by_email = v_email,
         decided_at = now(),
         note = coalesce(note, 'اتستبدل بطلب أحدث')
   where shop_id = p_shop_id and status = 'pending';

  insert into public.shop_subscription_payments
    (shop_id, plan_code, amount_egp, months, method, reference, note,
     requested_by, requested_by_email, kind, previous_plan_code, previous_due_on,
     carried_days, period_start, period_end)
  values
    (p_shop_id, v_plan.code, v_plan.price_egp, v_plan.months, p_method,
     nullif(btrim(coalesce(p_reference, '')), ''),
     nullif(btrim(coalesce(p_note, '')), ''),
     auth.uid(), v_email, v_kind, v_current, v_current_due,
     v_carried, v_start, v_end)
  returning id into v_id;

  return jsonb_build_object(
    'payment_id', v_id,
    'shop_id', p_shop_id,
    'plan_code', v_plan.code,
    'plan_name_ar', v_plan.name_ar,
    'amount_egp', v_plan.price_egp,
    'months', v_plan.months,
    'kind', v_kind,
    'previous_plan_code', v_current,
    'carried_days', v_carried,
    'period_start', v_start,
    'period_end', v_end,
    'status', 'pending',
    'requested_at', now()
  );
end;
$function$;

revoke all on function public.shop_request_subscription(text, text, text, text, text) from public, anon;
grant execute on function public.shop_request_subscription(text, text, text, text, text) to authenticated, service_role;

-- 6. the platform confirms: the period agreed at request time is the one applied
create or replace function public.platform_confirm_payment(
  p_payment_id bigint,
  p_paid_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_pay public.shop_subscription_payments;
  v_plan public.subscription_plans;
  v_paid date;
  v_start date;
  v_next date;
  v_previous text;
  v_previous_due date;
  v_email text;
begin
  perform public.assert_platform_admin();

  select * into v_pay from public.shop_subscription_payments p
   where p.id = p_payment_id
     for update;

  if v_pay.id is null then
    raise exception 'payment_not_found';
  end if;
  if v_pay.status <> 'pending' then
    raise exception 'payment_not_pending' using hint = v_pay.status;
  end if;

  select * into v_plan from public.subscription_plans sp where sp.code = v_pay.plan_code;

  v_paid := coalesce(p_paid_on, (now() at time zone 'Africa/Cairo')::date);
  v_start := coalesce(v_pay.period_start, v_paid);
  v_next := coalesce(v_pay.period_end, public.shop_next_due_date(v_paid, v_plan.months));

  select s.subscription_status, s.subscription_due_on
    into v_previous, v_previous_due
    from public.shops s where s.id = v_pay.shop_id
     for update;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = 'active',
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = null,
         subscription_due_on = v_next
   where id = v_pay.shop_id;

  update public.shop_subscription_payments
     set status = 'confirmed',
         decided_by = auth.uid(),
         decided_by_email = v_email,
         decided_at = now(),
         paid_on = v_paid,
         period_start = v_start,
         period_end = v_next
   where id = p_payment_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on,
     plan_code, amount_egp, payment_id, kind)
  values
    (v_pay.shop_id, 'active', v_previous, null, auth.uid(), v_email, 'payment', v_next,
     v_plan.code, v_pay.amount_egp, p_payment_id, v_pay.kind);

  return jsonb_build_object(
    'payment_id', p_payment_id,
    'shop_id', v_pay.shop_id,
    'status', 'active',
    'previous_status', v_previous,
    'previous_due_on', v_previous_due,
    'plan_code', v_plan.code,
    'plan_name_ar', v_plan.name_ar,
    'amount_egp', v_pay.amount_egp,
    'kind', v_pay.kind,
    'carried_days', v_pay.carried_days,
    'period_start', v_start,
    'paid_on', v_paid,
    'due_on', v_next,
    'changed_by_email', v_email
  );
end;
$function$;

revoke all on function public.platform_confirm_payment(bigint, date) from public, anon;
grant execute on function public.platform_confirm_payment(bigint, date) to authenticated, service_role;

-- 7. the platform's pending list carries the kind and the period --------------
drop function if exists public.platform_pending_payments();
create function public.platform_pending_payments()
returns table (
  payment_id bigint, shop_id text, shop_name text, plan_code text, plan_name_ar text,
  amount_egp numeric, months integer, method text, reference text, note text,
  requested_at timestamptz, requested_by_email text,
  kind text, previous_plan_code text, carried_days integer,
  period_start date, period_end date
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select p.id, p.shop_id, s.name_ar, p.plan_code, sp.name_ar, p.amount_egp, p.months,
           p.method, p.reference, p.note, p.requested_at, p.requested_by_email,
           p.kind, p.previous_plan_code, p.carried_days, p.period_start, p.period_end
      from public.shop_subscription_payments p
      join public.shops s on s.id = p.shop_id
      join public.subscription_plans sp on sp.code = p.plan_code
     where p.status = 'pending'
     order by p.requested_at;
end;
$function$;

revoke all on function public.platform_pending_payments() from public, anon;
grant execute on function public.platform_pending_payments() to authenticated, service_role;

-- 8. the platform's per-shop history carries the kind -------------------------
drop function if exists public.platform_shop_subscription_history(text);
create function public.platform_shop_subscription_history(p_shop_id text)
returns table (
  status text,
  previous_status text,
  note text,
  changed_by_email text,
  changed_at timestamptz,
  reason text,
  due_on date,
  plan_code text,
  plan_name_ar text,
  amount_egp numeric,
  payment_id bigint,
  kind text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select e.status, e.previous_status, e.note, e.changed_by_email, e.changed_at, e.reason,
           e.due_on, e.plan_code,
           (select sp.name_ar from public.subscription_plans sp where sp.code = e.plan_code),
           e.amount_egp, e.payment_id, e.kind
      from public.shop_subscription_events e
     where e.shop_id = p_shop_id
     order by e.changed_at desc, e.id desc
     limit 50;
end;
$function$;

revoke all on function public.platform_shop_subscription_history(text) from public, anon;
grant execute on function public.platform_shop_subscription_history(text) to authenticated, service_role;

-- 9. the platform owner reads and changes the renewal window ------------------
create or replace function public.platform_subscription_settings()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return jsonb_build_object(
    'renewal_window_days', public.subscription_renewal_window_days(),
    'updated_at', (select ps.updated_at from public.platform_settings ps
                    where ps.key = 'subscription_renewal_window_days'),
    'updated_by_email', (select ps.updated_by_email from public.platform_settings ps
                          where ps.key = 'subscription_renewal_window_days')
  );
end;
$function$;

revoke all on function public.platform_subscription_settings() from public, anon;
grant execute on function public.platform_subscription_settings() to authenticated, service_role;

create or replace function public.platform_save_subscription_settings(p_renewal_window_days integer)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_days integer;
  v_email text;
begin
  perform public.assert_platform_admin();

  v_days := greatest(least(coalesce(p_renewal_window_days, 14), 365), 0);

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  insert into public.platform_settings (key, value, note_ar, updated_at, updated_by, updated_by_email)
  values ('subscription_renewal_window_days', v_days::text,
          'التجديد بيفتح قبل انتهاء الباقة بكام يوم', now(), auth.uid(), v_email)
  on conflict (key) do update
     set value = excluded.value,
         updated_at = now(),
         updated_by = excluded.updated_by,
         updated_by_email = excluded.updated_by_email;

  return jsonb_build_object('renewal_window_days', v_days);
end;
$function$;

revoke all on function public.platform_save_subscription_settings(integer) from public, anon;
grant execute on function public.platform_save_subscription_settings(integer) to authenticated, service_role;
