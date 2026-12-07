-- Server-side smoke test for renewal and plan change.
--
-- One DO block that ends by raising, so everything rolls back. It proves:
--   * no plan on record  -> both plans read "new"
--   * a confirmed plan   -> that plan reads "renewal", the other reads "downgrade"/"upgrade"
--   * renewal is refused before the window, opens inside it, and starts at the current end
--   * a change of plan carries the unused days onto the end of the new period
--   * the renewal window comes from the settings table and can be changed
-- Read the result in the raised message.

do $$
declare
  v_out jsonb := '{}'::jsonb;
  v_owner jsonb;
  v_admin text;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_req jsonb;
  v_conf jsonb;
  v_due date;
  v_open boolean;
  v_opens date;
  v_err text;
  v_hint text;
  v_settings jsonb;
  v_yearly public.subscription_plans;
  v_monthly public.subscription_plans;
begin
  insert into public.shops (id, name_ar, name_en, is_active, subscription_status, subscription_grace_days)
  values ('subtest2', 'محل تجربة التجديد', 'Renewal test shop', true, 'active', 1);

  insert into public.shop_members (shop_id, user_id, role)
  values ('subtest2', '9cad22a9-cb28-46da-92d2-72d4e8008bc5', 'owner');

  select * into v_yearly from public.subscription_plans where code = 'yearly';
  select * into v_monthly from public.subscription_plans where code = 'monthly';
  select a.user_id::text into v_admin from public.platform_admins a limit 1;

  -- 1. no plan on record: both plans are a new request
  perform set_config('request.jwt.claims',
    '{"sub":"9cad22a9-cb28-46da-92d2-72d4e8008bc5","role":"authenticated"}', true);
  v_owner := public.shop_billing_overview('subtest2');
  v_out := v_out || jsonb_build_object(
    'no_plan_current', v_owner->>'current_plan_code',
    'no_plan_actions', (select jsonb_agg(p->>'action' order by p->>'code')
                          from jsonb_array_elements(v_owner->'plans') p),
    'no_plan_renewal_open', v_owner->'renewal_open');

  -- 2. he takes the yearly plan and the platform confirms it
  v_req := public.shop_request_subscription('subtest2', 'yearly', 'mobile_wallet', 'SMOKE-1', null);
  v_out := v_out || jsonb_build_object('new_kind', v_req->>'kind',
                                       'new_start', v_req->>'period_start',
                                       'new_end', v_req->>'period_end');

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_conf := public.platform_confirm_payment((v_req->>'payment_id')::bigint, v_today);
  v_due := (v_conf->>'due_on')::date;

  -- 3. now the yearly card is a renewal, the monthly card is a downgrade
  perform set_config('request.jwt.claims',
    '{"sub":"9cad22a9-cb28-46da-92d2-72d4e8008bc5","role":"authenticated"}', true);
  v_owner := public.shop_billing_overview('subtest2');
  v_out := v_out || jsonb_build_object(
    'current', v_owner->>'current_plan_code',
    'actions', (select jsonb_object_agg(p->>'code', p->>'action')
                  from jsonb_array_elements(v_owner->'plans') p),
    'yearly_is_current', (select (p->>'current')::boolean from jsonb_array_elements(v_owner->'plans') p
                           where p->>'code' = 'yearly'),
    'window_days', v_owner->'renewal_window_days',
    'opens_on', v_owner->'renewal_opens_on',
    'renewal_open', v_owner->'renewal_open');

  -- 4. renewing a year early is refused, and the refusal carries the date it opens
  begin
    perform public.shop_request_subscription('subtest2', 'yearly', 'mobile_wallet', null, null);
    v_err := 'no error (WRONG)';
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_err := sqlstate || ' ' || sqlerrm || ' hint=' || coalesce(v_hint, '');
  end;
  v_out := v_out || jsonb_build_object('early_renewal', v_err);

  -- 5. changing to the monthly plan carries every unused day onto the new period
  v_req := public.shop_request_subscription('subtest2', 'monthly', 'mobile_wallet', 'SMOKE-2', null);
  v_out := v_out || jsonb_build_object(
    'change_kind', v_req->>'kind',
    'change_carried', v_req->>'carried_days',
    'change_start', v_req->>'period_start',
    'change_end', v_req->>'period_end',
    'expected_carried', (v_due - v_today),
    'expected_end', (v_today + interval '1 month')::date + (v_due - v_today));

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_conf := public.platform_confirm_payment((v_req->>'payment_id')::bigint, v_today);
  v_out := v_out || jsonb_build_object('change_due', v_conf->>'due_on');

  -- 6. inside the window a renewal is allowed and starts at the current end date
  update public.shops set subscription_due_on = v_today + 10 where id = 'subtest2';
  perform set_config('request.jwt.claims',
    '{"sub":"9cad22a9-cb28-46da-92d2-72d4e8008bc5","role":"authenticated"}', true);
  v_owner := public.shop_billing_overview('subtest2');
  v_open := (v_owner->>'renewal_open')::boolean;
  v_opens := (v_owner->>'renewal_opens_on')::date;
  v_req := public.shop_request_subscription('subtest2', 'monthly', 'mobile_wallet', 'SMOKE-3', null);
  v_out := v_out || jsonb_build_object(
    'inside_window_open', v_open,
    'inside_window_opens_on', v_opens,
    'renewal_kind', v_req->>'kind',
    'renewal_start', v_req->>'period_start',
    'renewal_end', v_req->>'period_end',
    'renewal_start_is_due', (v_req->>'period_start')::date = (v_today + 10),
    'renewal_end_is_due_plus_month', (v_req->>'period_end')::date = public.shop_next_due_date(v_today + 10, 1));

  -- 7. the platform owner changes the window and the shop page follows
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_settings := public.platform_save_subscription_settings(30);
  perform set_config('request.jwt.claims',
    '{"sub":"9cad22a9-cb28-46da-92d2-72d4e8008bc5","role":"authenticated"}', true);
  v_owner := public.shop_billing_overview('subtest2');
  v_out := v_out || jsonb_build_object(
    'saved_window', v_settings->>'renewal_window_days',
    'overview_window_after_save', v_owner->'renewal_window_days',
    'opens_on_after_save', v_owner->'renewal_opens_on');

  -- 8. the log keeps the kind with the plan, the amount and the dates
  v_out := v_out || jsonb_build_object(
    'events', (select jsonb_agg(jsonb_build_object('kind', e.kind, 'plan', e.plan_code,
                                                   'amount', e.amount_egp, 'due', e.due_on)
                                  order by e.id)
                 from public.shop_subscription_events e where e.shop_id = 'subtest2'));

  raise exception 'SMOKE %', jsonb_pretty(v_out);
end;
$$;
