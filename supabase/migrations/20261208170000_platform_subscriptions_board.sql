-- 20261208170000_platform_subscriptions_board.sql
--
-- Everything about shop subscriptions in one call, for the platform's own
-- subscriptions page: where each shop stands, what is waiting on the owner, every
-- request that was decided, the plans and what they include, and the last few
-- changes of state per shop.
--
-- One round trip instead of one call per shop, and every figure counted from the
-- tables themselves so nothing can drift.

create or replace function public.platform_subscriptions_board()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_window int := public.subscription_renewal_window_days();
begin
  perform public.assert_platform_admin();

  return (
    with shop_rows as (
      select
        s.id,
        s.name_ar,
        s.logo_url,
        s.created_at,
        s.subscription_status as status,
        s.subscription_due_on as due_on,
        coalesce(s.subscription_grace_days, 0) as grace_days,
        s.subscription_changed_at as changed_at,
        s.subscription_note as note,
        lp.plan_code,
        lp.plan_name_ar,
        lp.paid_on as last_paid_on,
        lp.amount_egp as last_amount_egp,
        pend.payment_id as pending_payment_id,
        pend.amount_egp as pending_amount_egp,
        pend.plan_name_ar as pending_plan_name_ar,
        pend.requested_at as pending_requested_at
      from public.shops s
      left join lateral (
        select p.plan_code, pl.name_ar as plan_name_ar, p.paid_on, p.amount_egp
          from public.shop_subscription_payments p
          left join public.subscription_plans pl on pl.code = p.plan_code
         where p.shop_id = s.id and p.status = 'confirmed'
         order by coalesce(p.paid_on, p.requested_at::date) desc
         limit 1
      ) lp on true
      left join lateral (
        select p.id as payment_id, p.amount_egp, pl.name_ar as plan_name_ar, p.requested_at
          from public.shop_subscription_payments p
          left join public.subscription_plans pl on pl.code = p.plan_code
         where p.shop_id = s.id and p.status = 'pending'
         order by p.requested_at desc
         limit 1
      ) pend on true
    )
    select jsonb_build_object(
      'generated_at', now(),
      'renewal_window_days', v_window,

      'totals', jsonb_build_object(
        'shops', (select count(*)::int from shop_rows),
        'active', (select count(*)::int from shop_rows where status = 'active'),
        'expired', (select count(*)::int from shop_rows where status = 'expired'),
        'suspended', (select count(*)::int from shop_rows where status = 'suspended'),
        'due_soon', (select count(*)::int from shop_rows
                      where status = 'active' and due_on is not null
                        and due_on >= v_today and due_on <= v_today + v_window),
        'late', (select count(*)::int from shop_rows
                  where status = 'active' and due_on is not null
                    and due_on + grace_days < v_today),
        'no_due', (select count(*)::int from shop_rows where due_on is null),
        'requests_pending', (select count(*)::int from public.shop_subscription_payments where status = 'pending'),
        'needs_owner', (select count(*)::int from shop_rows
                         where status in ('expired', 'suspended')
                            or (due_on is not null and due_on + grace_days < v_today))
      ),

      'shops', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', r.id,
          'name_ar', r.name_ar,
          'logo_url', r.logo_url,
          'status', r.status,
          'due_on', r.due_on,
          'grace_days', r.grace_days,
          'changed_at', r.changed_at,
          'note', r.note,
          'plan_code', r.plan_code,
          'plan_name_ar', r.plan_name_ar,
          'last_paid_on', r.last_paid_on,
          'last_amount_egp', r.last_amount_egp,
          'pending_payment_id', r.pending_payment_id,
          'pending_amount_egp', r.pending_amount_egp,
          'pending_plan_name_ar', r.pending_plan_name_ar,
          'pending_requested_at', r.pending_requested_at,
          'events', (
            select coalesce(jsonb_agg(jsonb_build_object(
              'status', e.status,
              'previous_status', e.previous_status,
              'reason', e.reason,
              'note', e.note,
              'changed_at', e.changed_at,
              'changed_by_email', e.changed_by_email,
              'due_on', e.due_on,
              'plan_code', e.plan_code,
              'amount_egp', e.amount_egp,
              'kind', e.kind
            ) order by e.changed_at desc), '[]'::jsonb)
              from (
                select * from public.shop_subscription_events x
                 where x.shop_id = r.id
                 order by x.changed_at desc
                 limit 10
              ) e
          )
        ) order by r.created_at, r.id), '[]'::jsonb)
        from shop_rows r
      ),

      'requests', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'payment_id', p.id,
          'shop_id', p.shop_id,
          'shop_name', s.name_ar,
          'plan_code', p.plan_code,
          'plan_name_ar', pl.name_ar,
          'amount_egp', p.amount_egp,
          'months', p.months,
          'kind', p.kind,
          'method', p.method,
          'reference', p.reference,
          'note', p.note,
          'proof_path', p.proof_path,
          'requested_at', p.requested_at,
          'requested_by_email', p.requested_by_email,
          'period_start', p.period_start,
          'period_end', p.period_end,
          'carried_days', p.carried_days
        ) order by p.requested_at desc), '[]'::jsonb)
        from public.shop_subscription_payments p
        join public.shops s on s.id = p.shop_id
        left join public.subscription_plans pl on pl.code = p.plan_code
        where p.status = 'pending'
      ),

      'decided', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'payment_id', p.id,
          'shop_id', p.shop_id,
          'shop_name', s.name_ar,
          'plan_name_ar', pl.name_ar,
          'amount_egp', p.amount_egp,
          'status', p.status,
          'kind', p.kind,
          'paid_on', p.paid_on,
          'decided_at', p.decided_at,
          'requested_at', p.requested_at
        ) order by coalesce(p.decided_at, p.requested_at) desc), '[]'::jsonb)
        from (
          select * from public.shop_subscription_payments
           where status <> 'pending'
           order by coalesce(decided_at, requested_at) desc
           limit 20
        ) p
        join public.shops s on s.id = p.shop_id
        left join public.subscription_plans pl on pl.code = p.plan_code
      ),

      'plans', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'code', pl.code,
          'name_ar', pl.name_ar,
          'name_en', pl.name_en,
          'months', pl.months,
          'price_egp', pl.price_egp,
          'list_price_egp', pl.list_price_egp,
          'offer_note_ar', pl.offer_note_ar,
          'features_ar', pl.features_ar,
          'is_active', pl.is_active,
          'sort_order', pl.sort_order
        ) order by pl.sort_order, pl.code), '[]'::jsonb)
        from public.subscription_plans pl
      )
    )
  );
end;
$function$;

revoke all on function public.platform_subscriptions_board() from public, anon;
grant execute on function public.platform_subscriptions_board() to authenticated;
