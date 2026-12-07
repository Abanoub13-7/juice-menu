-- ---------------------------------------------------------------------------
-- The transfer screenshot that comes with a subscription request.
--
-- A request without proof is just the owner's word, so the proof is required at
-- request time and stored on the payment row itself. The bucket is private: a
-- file is readable by the members of the shop it belongs to and by the platform
-- admin, and only through a short-lived signed link. Nothing gets a public URL.
--
-- Path shape: <shop_id>/<kind>-<timestamp>.<ext>, so the shop a file belongs to
-- is the first segment and a policy can check it without a lookup table.
-- ---------------------------------------------------------------------------

-- 1. the private bucket ------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'subscription-proofs',
  'subscription-proofs',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2. only the shop's own people may add a proof, into their own folder --------
drop policy if exists subscription_proofs_member_insert on storage.objects;
create policy subscription_proofs_member_insert on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'subscription-proofs'
    and exists (
      select 1 from public.shop_members m
       where m.user_id = auth.uid()
         and m.shop_id = split_part(name, '/', 1)
    )
  );

-- 3. and only they, or the platform admin, may read one ----------------------
drop policy if exists subscription_proofs_read on storage.objects;
create policy subscription_proofs_read on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'subscription-proofs'
    and (
      exists (
        select 1 from public.shop_members m
         where m.user_id = auth.uid()
           and m.shop_id = split_part(name, '/', 1)
      )
      or exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
    )
  );

-- 4. the file that came with the request -------------------------------------
alter table public.shop_subscription_payments
  add column if not exists proof_path text;

-- 5. asking for a plan now needs the proof; the five-argument version is gone so
--    nothing can slip through without one
drop function if exists public.shop_request_subscription(text, text, text, text, text);

create function public.shop_request_subscription(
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
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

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

revoke all on function public.shop_request_subscription(text, text, text, text, text, text) from public, anon;
grant execute on function public.shop_request_subscription(text, text, text, text, text, text) to authenticated, service_role;

-- 6. the shop owner's page carries the path, so he can look at his own proof ---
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

revoke all on function public.shop_billing_overview(text) from public, anon;
grant execute on function public.shop_billing_overview(text) to authenticated, service_role;

-- 7. the platform's pending list carries the path, so he can open the proof -----
drop function if exists public.platform_pending_payments();
create function public.platform_pending_payments()
returns table (
  payment_id bigint, shop_id text, shop_name text, plan_code text, plan_name_ar text,
  amount_egp numeric, months integer, method text, reference text, note text,
  requested_at timestamptz, requested_by_email text,
  kind text, previous_plan_code text, carried_days integer,
  period_start date, period_end date, proof_path text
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
           p.kind, p.previous_plan_code, p.carried_days, p.period_start, p.period_end,
           p.proof_path
      from public.shop_subscription_payments p
      join public.shops s on s.id = p.shop_id
      join public.subscription_plans sp on sp.code = p.plan_code
     where p.status = 'pending'
     order by p.requested_at;
end;
$function$;

revoke all on function public.platform_pending_payments() from public, anon;
grant execute on function public.platform_pending_payments() to authenticated, service_role;
