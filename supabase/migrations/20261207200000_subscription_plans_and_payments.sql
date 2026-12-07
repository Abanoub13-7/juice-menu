-- 20261207200000_subscription_plans_and_payments.sql
--
-- The two plans the shop owner sees, his own payment request, and the platform owner's
-- confirmation of it.
--
-- Additive: three tables, three columns on the subscription history, one more allowed
-- status on the shop, and the functions that read and write them. Prices and plan
-- definitions live in a table, so they change from the platform page and not from a deploy.
--
-- One behaviour changes on purpose: the shop is no longer suspended automatically when a
-- plan runs out. The nightly run now only marks it 'expired', the shop keeps taking orders,
-- and switching it off stays the platform owner's own decision. The old suspension function
-- and its cron job are removed so nothing can close a shop by itself.

-- A. the plans
create table if not exists public.subscription_plans (
  code text primary key,
  name_ar text not null,
  name_en text,
  months integer not null check (months between 1 and 60),
  price_egp numeric(10,2) not null check (price_egp >= 0),
  list_price_egp numeric(10,2) check (list_price_egp is null or list_price_egp >= 0),
  offer_note_ar text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table public.subscription_plans enable row level security;
revoke all on public.subscription_plans from public, anon, authenticated;
grant select, insert, update, delete on public.subscription_plans to service_role;

insert into public.subscription_plans
  (code, name_ar, name_en, months, price_egp, list_price_egp, offer_note_ar, is_active, sort_order)
values
  ('monthly', 'الباقة الشهرية', 'Monthly', 1, 499, 900,
   'بدل 900 ج.م', true, 1),
  ('yearly', 'الباقة السنوية', 'Yearly', 12, 5000, 10000,
   'عرض: بدل 10,000 ج.م — وفّر 5,000 ج.م، وأرخص من 12 شهر شهري', true, 2)
on conflict (code) do nothing;

-- B. where the shop owner sends the money. The account is empty until the platform owner
-- fills it in from the platform page: a method with no account is shown as not set up yet.
create table if not exists public.platform_payment_channels (
  method text primary key,
  label_ar text not null,
  account text,
  holder text,
  note_ar text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table public.platform_payment_channels enable row level security;
revoke all on public.platform_payment_channels from public, anon, authenticated;
grant select, insert, update, delete on public.platform_payment_channels to service_role;

insert into public.platform_payment_channels
  (method, label_ar, account, holder, note_ar, is_active, sort_order)
values
  ('instapay', 'إنستاباي', null, null, 'حوّل على رقم إنستاباي وابعت صورة التحويل', true, 1),
  ('vodafone_cash', 'فودافون كاش', null, null, 'حوّل على محفظة فودافون كاش', true, 2),
  ('bank_transfer', 'تحويل بنكي', null, null, 'حوّل على الحساب البنكي', true, 3)
on conflict (method) do nothing;

-- C. the payment requests: the shop owner says he paid, the platform owner confirms it.
create table if not exists public.shop_subscription_payments (
  id bigserial primary key,
  shop_id text not null references public.shops(id) on delete cascade,
  plan_code text not null references public.subscription_plans(code),
  amount_egp numeric(10,2) not null check (amount_egp >= 0),
  months integer not null check (months between 1 and 60),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected', 'canceled')),
  method text,
  reference text,
  note text,
  requested_by uuid,
  requested_by_email text,
  requested_at timestamptz not null default now(),
  decided_by uuid,
  decided_by_email text,
  decided_at timestamptz,
  paid_on date,
  period_start date,
  period_end date
);

create index if not exists shop_subscription_payments_shop_idx
  on public.shop_subscription_payments (shop_id, requested_at desc);

-- One open request per shop: a second request replaces the first instead of stacking up.
create unique index if not exists shop_subscription_payments_one_pending
  on public.shop_subscription_payments (shop_id) where status = 'pending';

alter table public.shop_subscription_payments enable row level security;
revoke all on public.shop_subscription_payments from public, anon, authenticated;
grant select, insert, update, delete on public.shop_subscription_payments to service_role;
grant usage, select on sequence public.shop_subscription_payments_id_seq to service_role;

-- D. the history says which plan and how much money it was
alter table public.shop_subscription_events add column if not exists plan_code text;
alter table public.shop_subscription_events add column if not exists amount_egp numeric(10,2);
alter table public.shop_subscription_events add column if not exists payment_id bigint;

-- E. an expired plan is its own state: the shop still works, the platform owner decides
alter table public.shops drop constraint if exists shops_subscription_status_check;
alter table public.shops add constraint shops_subscription_status_check
  check (subscription_status in ('active', 'suspended', 'expired'));

-- F. one period forward from a date, clamped to the end of the month
--    (31 Jan + 1 month = 28/29 Feb, 29 Feb + 12 months = 28 Feb)
create or replace function public.shop_next_due_date(p_from date, p_months integer)
returns date
language sql
immutable
as $function$
  select (p_from + (greatest(coalesce(p_months, 1), 0) || ' months')::interval)::date;
$function$;

create or replace function public.shop_next_due_date(p_from date)
returns date
language sql
immutable
as $function$
  select public.shop_next_due_date(p_from, 1);
$function$;

-- G. the shop owner asks to renew: one open request per shop, priced by the plan table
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
  v_id bigint;
  v_email text;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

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
     requested_by, requested_by_email)
  values
    (p_shop_id, v_plan.code, v_plan.price_egp, v_plan.months, p_method,
     nullif(btrim(coalesce(p_reference, '')), ''),
     nullif(btrim(coalesce(p_note, '')), ''),
     auth.uid(), v_email)
  returning id into v_id;

  return jsonb_build_object(
    'payment_id', v_id,
    'shop_id', p_shop_id,
    'plan_code', v_plan.code,
    'plan_name_ar', v_plan.name_ar,
    'amount_egp', v_plan.price_egp,
    'months', v_plan.months,
    'status', 'pending',
    'requested_at', now()
  );
end;
$function$;

revoke all on function public.shop_request_subscription(text, text, text, text, text) from public, anon;
grant execute on function public.shop_request_subscription(text, text, text, text, text) to authenticated, service_role;

-- H. the shop owner withdraws his own open request
create or replace function public.shop_cancel_subscription_request(p_payment_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_shop text;
  v_status text;
  v_email text;
begin
  select p.shop_id, p.status into v_shop, v_status
    from public.shop_subscription_payments p
   where p.id = p_payment_id
     for update;

  if v_shop is null then
    raise exception 'payment_not_found';
  end if;

  perform public.assert_shop_member(v_shop, array['owner', 'admin']);

  if v_status <> 'pending' then
    raise exception 'payment_not_pending' using hint = v_status;
  end if;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shop_subscription_payments
     set status = 'canceled',
         decided_by = auth.uid(),
         decided_by_email = v_email,
         decided_at = now()
   where id = p_payment_id;

  return jsonb_build_object('payment_id', p_payment_id, 'status', 'canceled');
end;
$function$;

revoke all on function public.shop_cancel_subscription_request(bigint) from public, anon;
grant execute on function public.shop_cancel_subscription_request(bigint) to authenticated, service_role;

-- I. everything the shop owner's subscription page shows, in one call: the state, the
-- plans, where to pay, his open request and his own log. Staff of that shop only.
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
begin
  select * into v_shop from public.shops s where s.id = p_shop_id;

  if v_shop.id is null then
    raise exception 'shop_not_found';
  end if;

  perform public.assert_shop_member(v_shop.id);

  v_days := case when v_shop.subscription_due_on is null then null
                 else (v_shop.subscription_due_on - v_today) end;

  select to_jsonb(x) into v_pending from (
    select p.id, p.plan_code, sp.name_ar as plan_name_ar, p.amount_egp, p.months,
           p.method, p.reference, p.note, p.status, p.requested_at
      from public.shop_subscription_payments p
      join public.subscription_plans sp on sp.code = p.plan_code
     where p.shop_id = v_shop.id and p.status = 'pending'
     limit 1
  ) x;

  select to_jsonb(x) into v_plan from (
    select p.plan_code as code, sp.name_ar, p.amount_egp, p.months,
           p.paid_on as period_start, p.period_end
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
    'plan', v_plan,
    'pending', v_pending,
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', sp.code,
               'name_ar', sp.name_ar,
               'name_en', sp.name_en,
               'months', sp.months,
               'price_egp', sp.price_egp,
               'list_price_egp', sp.list_price_egp,
               'offer_note_ar', sp.offer_note_ar)
             order by sp.sort_order, sp.price_egp)
        from public.subscription_plans sp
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
               'plan_code', e.plan_code,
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

-- J. the platform side: the plans as stored, for the editor
create or replace function public.platform_subscription_plans()
returns table (
  code text, name_ar text, name_en text, months integer, price_egp numeric,
  list_price_egp numeric, offer_note_ar text, is_active boolean, sort_order integer,
  updated_at timestamptz, updated_by_email text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select p.code, p.name_ar, p.name_en, p.months, p.price_egp, p.list_price_egp,
           p.offer_note_ar, p.is_active, p.sort_order, p.updated_at,
           (select u.email::text from auth.users u where u.id = p.updated_by)
      from public.subscription_plans p
     order by p.sort_order, p.price_egp;
end;
$function$;

revoke all on function public.platform_subscription_plans() from public, anon;
grant execute on function public.platform_subscription_plans() to authenticated, service_role;

-- K. change a plan's price or length without a deploy
create or replace function public.platform_save_subscription_plan(
  p_code text,
  p_name_ar text,
  p_months integer,
  p_price_egp numeric,
  p_list_price_egp numeric default null,
  p_offer_note_ar text default null,
  p_is_active boolean default true,
  p_sort_order integer default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_row public.subscription_plans;
begin
  perform public.assert_platform_admin();

  if p_code is null or btrim(p_code) = '' then
    raise exception 'plan_code_required';
  end if;
  if p_price_egp is null or p_price_egp < 0 then
    raise exception 'bad_price';
  end if;
  if p_months is null or p_months < 1 or p_months > 60 then
    raise exception 'bad_months';
  end if;

  insert into public.subscription_plans
    (code, name_ar, months, price_egp, list_price_egp, offer_note_ar, is_active,
     sort_order, updated_at, updated_by)
  values
    (btrim(p_code), coalesce(nullif(btrim(p_name_ar), ''), btrim(p_code)), p_months,
     p_price_egp, p_list_price_egp, nullif(btrim(coalesce(p_offer_note_ar, '')), ''),
     coalesce(p_is_active, true), coalesce(p_sort_order, 99), now(), auth.uid())
  on conflict (code) do update
    set name_ar = excluded.name_ar,
        months = excluded.months,
        price_egp = excluded.price_egp,
        list_price_egp = excluded.list_price_egp,
        offer_note_ar = excluded.offer_note_ar,
        is_active = excluded.is_active,
        sort_order = case when p_sort_order is null
                          then public.subscription_plans.sort_order
                          else excluded.sort_order end,
        updated_at = now(),
        updated_by = auth.uid()
  returning * into v_row;

  return jsonb_build_object(
    'code', v_row.code,
    'name_ar', v_row.name_ar,
    'months', v_row.months,
    'price_egp', v_row.price_egp,
    'list_price_egp', v_row.list_price_egp,
    'offer_note_ar', v_row.offer_note_ar,
    'is_active', v_row.is_active
  );
end;
$function$;

revoke all on function public.platform_save_subscription_plan(text, text, integer, numeric, numeric, text, boolean, integer) from public, anon;
grant execute on function public.platform_save_subscription_plan(text, text, integer, numeric, numeric, text, boolean, integer) to authenticated, service_role;

-- L. the payment methods as stored, for the editor
create or replace function public.platform_payment_channels()
returns table (
  method text, label_ar text, account text, holder text, note_ar text,
  is_active boolean, sort_order integer, updated_at timestamptz
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select c.method, c.label_ar, c.account, c.holder, c.note_ar, c.is_active,
           c.sort_order, c.updated_at
      from public.platform_payment_channels c
     order by c.sort_order, c.method;
end;
$function$;

revoke all on function public.platform_payment_channels() from public, anon;
grant execute on function public.platform_payment_channels() to authenticated, service_role;

-- M. set the number or account the shop owner pays to
create or replace function public.platform_save_payment_channel(
  p_method text,
  p_label_ar text default null,
  p_account text default null,
  p_holder text default null,
  p_note_ar text default null,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_row public.platform_payment_channels;
begin
  perform public.assert_platform_admin();

  if p_method is null or btrim(p_method) = '' then
    raise exception 'method_required';
  end if;

  insert into public.platform_payment_channels
    (method, label_ar, account, holder, note_ar, is_active, updated_at, updated_by)
  values
    (btrim(p_method),
     coalesce(nullif(btrim(p_label_ar), ''), btrim(p_method)),
     nullif(btrim(coalesce(p_account, '')), ''),
     nullif(btrim(coalesce(p_holder, '')), ''),
     nullif(btrim(coalesce(p_note_ar, '')), ''),
     coalesce(p_is_active, true), now(), auth.uid())
  on conflict (method) do update
    set label_ar = coalesce(nullif(btrim(p_label_ar), ''), public.platform_payment_channels.label_ar),
        account = case when p_account is null then public.platform_payment_channels.account
                       else nullif(btrim(p_account), '') end,
        holder = case when p_holder is null then public.platform_payment_channels.holder
                      else nullif(btrim(p_holder), '') end,
        note_ar = case when p_note_ar is null then public.platform_payment_channels.note_ar
                       else nullif(btrim(p_note_ar), '') end,
        is_active = coalesce(p_is_active, public.platform_payment_channels.is_active),
        updated_at = now(),
        updated_by = auth.uid()
  returning * into v_row;

  return jsonb_build_object(
    'method', v_row.method,
    'label_ar', v_row.label_ar,
    'account', v_row.account,
    'holder', v_row.holder,
    'note_ar', v_row.note_ar,
    'is_active', v_row.is_active
  );
end;
$function$;

revoke all on function public.platform_save_payment_channel(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.platform_save_payment_channel(text, text, text, text, text, boolean) to authenticated, service_role;

-- N. the requests waiting for the platform owner, every shop
create or replace function public.platform_pending_payments()
returns table (
  payment_id bigint, shop_id text, shop_name text, plan_code text, plan_name_ar text,
  amount_egp numeric, months integer, method text, reference text, note text,
  requested_at timestamptz, requested_by_email text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select p.id, p.shop_id, s.name_ar, p.plan_code, sp.name_ar, p.amount_egp, p.months,
           p.method, p.reference, p.note, p.requested_at, p.requested_by_email
      from public.shop_subscription_payments p
      join public.shops s on s.id = p.shop_id
      join public.subscription_plans sp on sp.code = p.plan_code
     where p.status = 'pending'
     order by p.requested_at;
end;
$function$;

revoke all on function public.platform_pending_payments() from public, anon;
grant execute on function public.platform_pending_payments() to authenticated, service_role;

-- O. confirm a payment: the shop goes back to active and the period runs from the day it
--    was paid — one month for the monthly plan, a full year on the same day for the yearly.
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
  v_next := public.shop_next_due_date(v_paid, v_plan.months);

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
         period_start = v_paid,
         period_end = v_next
   where id = p_payment_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on,
     plan_code, amount_egp, payment_id)
  values
    (v_pay.shop_id, 'active', v_previous, null, auth.uid(), v_email, 'payment', v_next,
     v_plan.code, v_pay.amount_egp, p_payment_id);

  return jsonb_build_object(
    'payment_id', p_payment_id,
    'shop_id', v_pay.shop_id,
    'status', 'active',
    'previous_status', v_previous,
    'previous_due_on', v_previous_due,
    'plan_code', v_plan.code,
    'plan_name_ar', v_plan.name_ar,
    'amount_egp', v_pay.amount_egp,
    'paid_on', v_paid,
    'due_on', v_next,
    'changed_by_email', v_email
  );
end;
$function$;

revoke all on function public.platform_confirm_payment(bigint, date) from public, anon;
grant execute on function public.platform_confirm_payment(bigint, date) to authenticated, service_role;

-- P. refuse a request: the shop keeps whatever state it had
create or replace function public.platform_reject_payment(
  p_payment_id bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_pay public.shop_subscription_payments;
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

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shop_subscription_payments
     set status = 'rejected',
         decided_by = auth.uid(),
         decided_by_email = v_email,
         decided_at = now(),
         note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_payment_id;

  return jsonb_build_object('payment_id', p_payment_id, 'status', 'rejected');
end;
$function$;

revoke all on function public.platform_reject_payment(bigint, text) from public, anon;
grant execute on function public.platform_reject_payment(bigint, text) to authenticated, service_role;

-- Q. the platform owner records a payment himself (the «تم الدفع» button). The plan is the
--    one given, else the shop's open request, else the plan of its last payment, else monthly.
drop function if exists public.platform_mark_shop_paid(text, date);
create or replace function public.platform_mark_shop_paid(
  p_shop_id text,
  p_paid_on date default null,
  p_plan_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous_status text;
  v_previous_due date;
  v_paid date := coalesce(p_paid_on, (now() at time zone 'Africa/Cairo')::date);
  v_plan public.subscription_plans;
  v_next date;
  v_email text;
  v_payment_id bigint;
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

  select * into v_plan
    from public.subscription_plans sp
   where sp.code = coalesce(
           p_plan_code,
           (select p.plan_code from public.shop_subscription_payments p
             where p.shop_id = p_shop_id and p.status = 'pending'
             order by p.requested_at desc limit 1),
           (select p.plan_code from public.shop_subscription_payments p
             where p.shop_id = p_shop_id and p.status = 'confirmed'
             order by p.decided_at desc nulls last, p.id desc limit 1),
           'monthly')
     and sp.is_active;

  if v_plan.code is null then
    raise exception 'plan_not_found';
  end if;

  -- the period runs from the day it was paid: one month, or a full year on the same day
  v_next := public.shop_next_due_date(v_paid, v_plan.months);

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  -- the money lands in the same table as the shop's own requests, already confirmed
  insert into public.shop_subscription_payments
    (shop_id, plan_code, amount_egp, months, status, method, note,
     requested_by, requested_by_email, requested_at,
     decided_by, decided_by_email, decided_at, paid_on, period_start, period_end)
  values
    (p_shop_id, v_plan.code, v_plan.price_egp, v_plan.months, 'confirmed', 'platform', null,
     auth.uid(), v_email, now(),
     auth.uid(), v_email, now(), v_paid, v_paid, v_next)
  returning id into v_payment_id;

  update public.shop_subscription_payments
     set status = 'confirmed',
         decided_by = auth.uid(),
         decided_by_email = v_email,
         decided_at = now(),
         paid_on = v_paid,
         period_start = v_paid,
         period_end = v_next
   where shop_id = p_shop_id and status = 'pending';

  update public.shops
     set subscription_status = 'active',
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = null,
         subscription_due_on = v_next
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on,
     plan_code, amount_egp, payment_id)
  values
    (p_shop_id, 'active', v_previous_status, null, auth.uid(), v_email, 'payment', v_next,
     v_plan.code, v_plan.price_egp, v_payment_id);

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', 'active',
    'previous_status', v_previous_status,
    'previous_due_on', v_previous_due,
    'plan_code', v_plan.code,
    'plan_name_ar', v_plan.name_ar,
    'amount_egp', v_plan.price_egp,
    'paid_on', v_paid,
    'due_on', v_next,
    'payment_id', v_payment_id,
    'changed_by_email', v_email
  );
end;
$function$;

revoke all on function public.platform_mark_shop_paid(text, date, text) from public, anon;
grant execute on function public.platform_mark_shop_paid(text, date, text) to authenticated, service_role;

-- R. the manual switch now also accepts the expired state, and still says why in the history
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

  if p_status is null or p_status not in ('active', 'suspended', 'expired') then
    raise exception 'bad_status' using hint = 'active, suspended or expired';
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

-- S. the two platform readers carry the plan, the amount and the open request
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
  last_reason text,
  plan_code text,
  plan_name_ar text,
  amount_egp numeric,
  pending_payment_id bigint,
  pending_plan_code text,
  pending_amount_egp numeric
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
             where e.shop_id = s.id order by e.changed_at desc, e.id desc limit 1),
           (select p.plan_code from public.shop_subscription_payments p
             where p.shop_id = s.id and p.status = 'confirmed'
             order by p.decided_at desc nulls last, p.id desc limit 1),
           (select sp.name_ar from public.shop_subscription_payments p
              join public.subscription_plans sp on sp.code = p.plan_code
             where p.shop_id = s.id and p.status = 'confirmed'
             order by p.decided_at desc nulls last, p.id desc limit 1),
           (select p.amount_egp from public.shop_subscription_payments p
             where p.shop_id = s.id and p.status = 'confirmed'
             order by p.decided_at desc nulls last, p.id desc limit 1),
           (select p.id from public.shop_subscription_payments p
             where p.shop_id = s.id and p.status = 'pending'
             order by p.requested_at desc limit 1),
           (select p.plan_code from public.shop_subscription_payments p
             where p.shop_id = s.id and p.status = 'pending'
             order by p.requested_at desc limit 1),
           (select p.amount_egp from public.shop_subscription_payments p
             where p.shop_id = s.id and p.status = 'pending'
             order by p.requested_at desc limit 1)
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
  due_on date,
  plan_code text,
  plan_name_ar text,
  amount_egp numeric,
  payment_id bigint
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
           e.amount_egp, e.payment_id
      from public.shop_subscription_events e
     where e.shop_id = p_shop_id
     order by e.changed_at desc, e.id desc
     limit 50;
end;
$function$;

revoke all on function public.platform_shop_subscription_history(text) from public, anon;
grant execute on function public.platform_shop_subscription_history(text) to authenticated, service_role;

-- T. the nightly run marks a run-out plan as expired instead of closing the shop
drop function if exists public.shop_subscription_suspend_overdue();

create or replace function public.shop_subscription_expire_overdue()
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
       -- grace means the shop is marked expired on the 17th
       and s.subscription_due_on + coalesce(s.subscription_grace_days, 0) < v_today
     for update
  loop
    update public.shops
       set subscription_status = 'expired',
           subscription_changed_at = now(),
           subscription_changed_by = null,
           subscription_note = null
     where id = r.id;

    insert into public.shop_subscription_events
      (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on)
    values
      (r.id, 'expired', 'active', null, null, null, 'auto_due', r.subscription_due_on);

    shop_id := r.id;
    due_on := r.subscription_due_on;
    return next;
  end loop;
end;
$function$;

revoke all on function public.shop_subscription_expire_overdue() from public, anon, authenticated;
grant execute on function public.shop_subscription_expire_overdue() to service_role;

-- U. a suspended shop refuses orders; an expired one keeps working until the platform
--    owner switches it off himself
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

  if v_status = 'suspended' then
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

-- V. one nightly job, just after midnight in Cairo (22:05 UTC in winter, 01:05 in summer)
create extension if not exists pg_cron;

do $block$
begin
  if exists (select 1 from cron.job where jobname = 'shop-subscription-overdue') then
    perform cron.unschedule('shop-subscription-overdue');
  end if;
  if exists (select 1 from cron.job where jobname = 'shop-subscription-expire') then
    perform cron.unschedule('shop-subscription-expire');
  end if;
end;
$block$;

select cron.schedule(
  'shop-subscription-expire',
  '5 22 * * *',
  $job$select public.shop_subscription_expire_overdue()$job$
);
