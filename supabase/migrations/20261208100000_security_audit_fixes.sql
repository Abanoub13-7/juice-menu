-- Full security audit, 2026-12-08.
--
-- Four things a stranger or a lower role could reach, and one leftover helper that
-- trusted a token claim instead of the member table. No schema change.

-- 1) get_shop_state_by_slug is what a shop's customer page reads to know whether the
--    shop is open, so it has to stay callable by a visitor. It also handed back the
--    platform's internal subscription note and the exact moment the subscription
--    changed, for any shop id a visitor typed. It now answers only the question the
--    page asks: the shop id, its status and whether it is active.
create or replace function public.get_shop_state_by_slug(p_slug text)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'shop_id', s.id,
    'subscription_status', s.subscription_status,
    'is_active', s.is_active
  )
  from public.shops s
  where s.id = p_slug;
$$;

-- 2) shop_billing_overview let a barista read the shop's plan, what it paid, the
--    platform's payment channels and the transfer proof paths. Billing is the owner's
--    business, exactly as get_shop_billing already says.
CREATE OR REPLACE FUNCTION public.shop_billing_overview(p_shop_id text)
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
  perform public.assert_shop_member(v_shop.id, array['owner', 'admin']);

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

-- 3) assert_admin() was the old check: it trusted app_metadata.role = 'admin', a claim
--    carried on the account rather than a row in shop_members. Nothing calls it any
--    more, and a leftover account with that claim would have passed it.
drop function if exists public.assert_admin();

-- 4) Trigger functions are not reachable through the API on purpose.
revoke execute on function public.recalc_order_total() from anon, authenticated;
revoke execute on function public.orders_refuse_suspended_shop() from public;

-- 5) get_order_by_token is the one function that hands an order to a guest. Its
--    search_path pinned public but not pg_catalog; it now pins both, like every other
--    definer function.

CREATE OR REPLACE FUNCTION public.get_order_by_token(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'id', o.id,
    'shop_id', o.shop_id,
    'shop', jsonb_build_object(
      'id', s.id, 'name_ar', s.name_ar, 'name_en', s.name_en,
      'phone', s.phone, 'address', s.address, 'currency_label', s.currency_label
    ),
    'public_token', o.public_token,
    'display_code', o.display_code,
    'status', o.status,
    'channel', o.channel,
    'delivery_confirmed', o.delivery_confirmed,
    'total_amount', o.total_amount,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'table_number', o.table_number,
    'items', coalesce(
      (select jsonb_agg(jsonb_build_object(
        'id', i.id, 'order_id', i.order_id, 'product_id', i.product_id,
        'product_name_snapshot', i.product_name_snapshot, 'size', i.size,
        'quantity', i.quantity, 'unit_price', i.unit_price, 'subtotal', i.subtotal,
        'notes', i.notes, 'addons', i.addons, 'addons_total', i.addons_total
      ) order by i.id) from public.order_items i where i.order_id = o.id),
      '[]'::jsonb
    )
  )
  into result
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.public_token = p_token
    and o.created_at >= now() - interval '24 hours';

  return result;
end;
$function$;
