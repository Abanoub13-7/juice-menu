-- Rollback for 20261207210000_subscription_renewal_and_plan_change.
-- Puts the four readers and the two writers back to their previous shape, then
-- removes the renewal window and the columns this migration added.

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

drop function if exists public.platform_pending_payments();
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

drop function if exists public.platform_shop_subscription_history(p_shop_id text);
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

drop function if exists public.platform_save_subscription_settings(integer);
drop function if exists public.platform_subscription_settings();
drop function if exists public.subscription_renewal_window_days();

alter table public.shop_subscription_events drop constraint if exists shop_subscription_events_kind_check;
alter table public.shop_subscription_events drop column if exists kind;

alter table public.shop_subscription_payments drop constraint if exists shop_subscription_payments_kind_check;
alter table public.shop_subscription_payments
  drop column if exists kind,
  drop column if exists previous_plan_code,
  drop column if exists previous_due_on,
  drop column if exists carried_days;

drop table if exists public.platform_settings;
