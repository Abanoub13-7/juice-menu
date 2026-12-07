-- Rollback for 20261207202000_subscription_plan_features_and_currency.sql
--
-- Takes the feature list and the payment currency back out and puts the three functions
-- this migration replaced back the way 20261207200000 left them.

alter table public.subscription_plans drop column if exists features_ar;
alter table public.shop_subscription_payments drop column if exists currency;

drop function if exists public.platform_save_subscription_plan(text, text, integer, numeric, numeric, text, boolean, integer, text[]);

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

drop function if exists public.platform_subscription_plans();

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

drop function if exists public.shop_billing_overview(text);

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

