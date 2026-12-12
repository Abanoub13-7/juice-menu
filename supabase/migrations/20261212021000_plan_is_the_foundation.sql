-- ---------------------------------------------------------------------------
-- A plan is the foundation of a shop: no live plan, no shop.
--
-- Two things were true before this file: a shop that had never paid kept the
-- column default 'active' and was served, and a shop whose plan had run out was
-- served too, because nothing but an explicit 'suspended' ever closed a shop.
-- Both are decided here from the plan the shop actually has and its due date
-- against today in Cairo, not from the existence of a payment row.
--
--   shop_serving_state(shop) -> 'serving' | 'trial' | 'no_plan' | 'expired' | 'suspended' | 'missing'
--   shop_is_serving(shop)    -> the one boolean everything else reads
--
-- Enforcement is in three places, so a locked shop cannot act around the UI:
--   1. get_shop_state_by_slug tells every page, customer and console, the answer.
--   2. assert_shop_member - the guard behind every shop-scoped console RPC - refuses
--      when the shop is not serving, with the four functions that carry the renewal
--      path moved to assert_shop_member_any_state so paying still works.
--   3. A trigger and a restrictive read policy on the shop's own tables catch a
--      direct PostgREST call that skips the RPCs altogether.
--
-- A shop on a trial carries its own end date (`trial_until`). A trial serves like a plan
-- and stops on its own the day after that date, falling through to no_plan or expired -
-- no payment row is written for it, so the money table keeps only money.
--
-- The grace column is honoured: a plan serves through its due day plus
-- subscription_grace_days, which is the same window the console already announces.
-- A shop with no plan at all has no grace: nothing is recorded, so nothing is open.
-- ---------------------------------------------------------------------------

-- 0. the trial, which is a date on the shop -------------------------------------
alter table public.shops add column if not exists trial_until date;

-- Shops that are running today without a plan keep running: each gets the trial the owner
-- chose, 10 days from today in Cairo (to 2026-12-22), and he moves any of them to its own
-- date with platform_set_shop_trial afterwards.
update public.shops
   set trial_until = (now() at time zone 'Africa/Cairo')::date + 10
 where trial_until is null
   and subscription_due_on is null;

-- 1. the one answer -----------------------------------------------------------
create or replace function public.shop_serving_state(p_shop_id text)
returns text
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select case
    when s.id is null then 'missing'
    when s.subscription_status = 'suspended' then 'suspended'
    when s.trial_until is not null
         and s.trial_until >= (now() at time zone 'Africa/Cairo')::date then 'trial'
    when s.subscription_due_on is null then 'no_plan'
    when (s.subscription_due_on + coalesce(s.subscription_grace_days, 0))
         < (now() at time zone 'Africa/Cairo')::date then 'expired'
    else 'serving'
  end
  from public.shops s
  where s.id = p_shop_id;
$function$;

revoke all on function public.shop_serving_state(text) from public, anon;
grant execute on function public.shop_serving_state(text) to authenticated, service_role;

create or replace function public.shop_is_serving(p_shop_id text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(public.shop_serving_state(p_shop_id) in ('serving', 'trial'), false);
$function$;

-- anon needs it too: the read policy below is checked as the caller, and a signed-out
-- customer reading a menu has to get an answer, not a permission error.
revoke all on function public.shop_is_serving(text) from public;
grant execute on function public.shop_is_serving(text) to anon, authenticated, service_role;

-- 2. what every page reads ----------------------------------------------------
create or replace function public.get_shop_state_by_slug(p_slug text)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'shop_id', s.id,
    'subscription_status', s.subscription_status,
    'is_active', s.is_active,
    'due_on', s.subscription_due_on,
    'has_plan', s.subscription_due_on is not null,
    'trial_until', s.trial_until,
    'serving_state', public.shop_serving_state(s.id),
    'serving', public.shop_is_serving(s.id)
  )
  from public.shops s
  where s.id = p_slug;
$$;

revoke all on function public.get_shop_state_by_slug(text) from public, anon;
grant execute on function public.get_shop_state_by_slug(text) to anon, authenticated, service_role;

-- 3. the last line of defence for an order ------------------------------------
create or replace function public.orders_refuse_suspended_shop()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_state text;
begin
  v_state := public.shop_serving_state(new.shop_id);

  if v_state = 'suspended' then
    raise exception 'shop_suspended'
      using errcode = '23514',
            hint = 'اشتراك المحل موقوف: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  -- A trial is a live shop: the same boolean every other door uses answers here too.
  if not public.shop_is_serving(new.shop_id) then
    raise exception 'shop_not_serving'
      using errcode = '23514',
            hint = 'المحل مش مفعّل من غير باقة: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  return new;
end;
$function$;

drop trigger if exists orders_refuse_suspended_shop on public.orders;
create trigger orders_refuse_suspended_shop
  before insert on public.orders
  for each row execute function public.orders_refuse_suspended_shop();

revoke all on function public.orders_refuse_suspended_shop() from public, anon, authenticated;

-- 4. the guard behind every shop-scoped RPC -----------------------------------
-- The old body, kept for the four functions that carry the renewal path.
create or replace function public.assert_shop_member_any_state(
  p_shop_id text,
  p_roles text[] default array['owner', 'admin', 'barista']
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if public.am_i_platform_admin() then
    return;
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    raise exception 'Not allowed for this shop';
  end if;
end;
$function$;

revoke all on function public.assert_shop_member_any_state(text, text[]) from public, anon;
grant execute on function public.assert_shop_member_any_state(text, text[]) to authenticated, service_role;

create or replace function public.assert_shop_member(
  p_shop_id text,
  p_roles text[] default array['owner', 'admin', 'barista']
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- The platform admin repairs billing, so it is never locked out of a shop.
  if public.am_i_platform_admin() then
    return;
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    raise exception 'Not allowed for this shop';
  end if;

  -- A shop that is not serving has no console. Its people can still pay for it: the
  -- renewal functions call assert_shop_member_any_state instead of this one.
  if not public.shop_is_serving(p_shop_id) then
    raise exception 'shop_not_serving'
      using errcode = '23514',
            hint = 'الاشتراك مش مفعّل: جدّد الباقة الأول';
  end if;
end;
$function$;

revoke all on function public.assert_shop_member(text, text[]) from public, anon;
grant execute on function public.assert_shop_member(text, text[]) to authenticated, service_role;

-- 5. the renewal path keeps working while the shop is locked -------------------
-- Same bodies as they are today, with the one guard call swapped. Without this the
-- owner could not reach the page that opens the shop again.

-- get_shop_billing keeps working on a locked shop
create or replace function public.get_shop_billing(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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

  -- The owner's business, not the barista's.
  perform public.assert_shop_member_any_state(v_id, array['owner', 'admin']);

  return jsonb_build_object(
    'shop_id', v_id,
    'status', v_status,
    'due_on', v_due,
    'grace_days', coalesce(v_grace, 0)
  );
end;
$function$;

-- shop_billing_overview keeps working on a locked shop
create or replace function public.shop_billing_overview(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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

  -- Billing is the owner's business, not the barista's (same rule as get_shop_billing).
  perform public.assert_shop_member_any_state(v_shop.id, array['owner', 'admin']);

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
           p.kind, p.carried_days, p.period_start, p.period_end, p.proof_path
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
               'proof_path', p.proof_path,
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

-- shop_request_subscription keeps working on a locked shop
create or replace function public.shop_request_subscription(
  p_shop_id text,
  p_plan_code text,
  p_method text default null,
  p_reference text default null,
  p_note text default null,
  p_proof_path text default null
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
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
begin
  perform public.assert_shop_member_any_state(p_shop_id, array['owner', 'admin']);

  select * into v_shop from public.shops s where s.id = p_shop_id;
  if v_shop.id is null then
    raise exception 'shop_not_found';
  end if;

  if v_proof is null then
    raise exception 'proof_required' using hint = 'upload the transfer confirmation';
  end if;
  if split_part(v_proof, '/', 1) <> p_shop_id then
    raise exception 'bad_proof_path';
  end if;
  if not exists (
    select 1 from storage.objects o
     where o.bucket_id = 'subscription-proofs' and o.name = v_proof
  ) then
    raise exception 'proof_missing' using hint = v_proof;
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
     carried_days, period_start, period_end, proof_path)
  values
    (p_shop_id, v_plan.code, v_plan.price_egp, v_plan.months, p_method,
     nullif(btrim(coalesce(p_reference, '')), ''),
     nullif(btrim(coalesce(p_note, '')), ''),
     auth.uid(), v_email, v_kind, v_current, v_current_due,
     v_carried, v_start, v_end, v_proof)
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
    'proof_path', v_proof,
    'status', 'pending',
    'requested_at', now()
  );
end;
$function$;

-- shop_cancel_subscription_request keeps working on a locked shop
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

  perform public.assert_shop_member_any_state(v_shop, array['owner', 'admin']);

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

-- 6. a direct call that skips the RPCs ----------------------------------------
create or replace function public.refuse_writes_when_not_serving()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_shop text;
  v_row jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
  -- The nightly job and anything running as the service role have no auth.uid(),
  -- and the platform admin is the login that repairs billing: neither is locked.
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if public.am_i_platform_admin() then
    return coalesce(new, old);
  end if;

  v_shop := coalesce(v_row->>'shop_id', v_row->>'id');
  if v_shop is null then
    return coalesce(new, old);
  end if;

  if not public.shop_is_serving(v_shop) then
    raise exception 'shop_not_serving'
      using errcode = '23514',
            hint = 'الاشتراك مش مفعّل: جدّد الباقة الأول';
  end if;

  return coalesce(new, old);
end;
$function$;

revoke all on function public.refuse_writes_when_not_serving() from public, anon, authenticated;

do $$
declare
  t text;
  tables text[] := array[
    'shops',
    'shop_members',
    'shop_tables',
    'table_sessions',
    'menu_catalog',
    'menu_categories',
    'menu_addons',
    'menu_product_addons',
    'menu_product_addons_off',
    'menu_size_rename_log',
    'order_driver_links'
  ];
begin
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('drop trigger if exists refuse_writes_when_not_serving on public.%I', t);
    execute format(
      'create trigger refuse_writes_when_not_serving before insert or update or delete on public.%I for each row execute function public.refuse_writes_when_not_serving()',
      t
    );
  end loop;
end;
$$;

-- and the same for a direct read of the shop's own content, for the console and for a
-- customer's browser alike: a shop that is not serving has nothing to read. Restrictive, so it holds
-- on top of whatever permissive policy a table already has. A security-definer RPC
-- (every read the app itself makes) is unaffected; this is for a hand-made call.
do $$
declare
  t text;
  tables text[] := array[
    'shop_members',
    'shop_tables',
    'table_sessions',
    'menu_catalog',
    'menu_categories',
    'menu_addons',
    'menu_product_addons',
    'menu_product_addons_off',
    'menu_size_rename_log',
    'order_driver_links'
  ];
begin
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('drop policy if exists serving_only_read on public.%I', t);
    execute format('drop policy if exists serving_only_read_anon on public.%I', t);
    execute format(
      'create policy serving_only_read on public.%I as restrictive for select to authenticated using (public.shop_is_serving(shop_id) or public.am_i_platform_admin())',
      t
    );
    execute format(
      'create policy serving_only_read_anon on public.%I as restrictive for select to anon using (public.shop_is_serving(shop_id))',
      t
    );
  end loop;
end;
$$;

-- 7. the platform owner moves one shop's trial ---------------------------------
-- The trial is a date, so giving a shop a different length is one call. Null clears it,
-- and a cleared trial leaves the shop on whatever plan its due date says.
create or replace function public.platform_set_shop_trial(p_shop_id text, p_until date)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous date;
begin
  perform public.assert_platform_admin();

  select s.trial_until into v_previous
    from public.shops s
   where s.id = p_shop_id
     for update;

  if not found then
    raise exception 'shop_not_found';
  end if;

  update public.shops set trial_until = p_until where id = p_shop_id;

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'trial_until', p_until,
    'previous_trial_until', v_previous,
    'serving_state', public.shop_serving_state(p_shop_id)
  );
end;
$function$;

revoke all on function public.platform_set_shop_trial(text, date) from public, anon;
grant execute on function public.platform_set_shop_trial(text, date) to authenticated, service_role;
