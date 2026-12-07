-- Server-side smoke test for the subscription work.
--
-- Everything happens inside one DO block that ends by raising, so the transaction rolls
-- back and no row survives: this proves the functions without touching the live data.
-- Read the result in the raised message.

do $$
declare
  v_out jsonb := '{}'::jsonb;
  v_owner jsonb;
  v_req jsonb;
  v_pending int;
  v_conf jsonb;
  v_status text;
  v_due date;
  v_today date := current_date;
  v_pay jsonb;
  v_orders int;
  v_barista_note text;
  v_suspended_note text;
  v_admin text;
begin
  insert into public.shops (id, name_ar, name_en, is_active, subscription_status, subscription_grace_days)
  values ('subtest', 'محل تجربة الاشتراك', 'Subscription test shop', true, 'active', 1);

  -- two real logins stand in as this shop's owner and barista; the whole block rolls back
  insert into public.shop_members (shop_id, user_id, role)
  values ('subtest', '9cad22a9-cb28-46da-92d2-72d4e8008bc5', 'owner'),
         ('subtest', '33b2f25f-6d98-4de6-a363-e6138df3efe2', 'barista');

  select a.user_id::text into v_admin from public.platform_admins a limit 1;

  -- 1. the shop owner opens his page
  perform set_config('request.jwt.claims', '{"sub":"9cad22a9-cb28-46da-92d2-72d4e8008bc5","role":"authenticated"}', true);
  v_owner := public.shop_billing_overview('subtest');
  v_out := v_out || jsonb_build_object(
    'plans', v_owner->'plans',
    'channels', v_owner->'channels',
    'status', v_owner->'status',
    'due_on', v_owner->'due_on'
  );

  -- 2. he asks for the yearly plan
  v_req := public.shop_request_subscription('subtest', 'yearly', 'mobile_wallet', 'TEST-REF-1', 'تجربة');
  v_out := v_out || jsonb_build_object('request', v_req);
  v_out := v_out || jsonb_build_object('pending_on_page', (public.shop_billing_overview('subtest'))->'pending');

  -- 3. a barista may read the page but may not send a request
  perform set_config('request.jwt.claims', '{"sub":"33b2f25f-6d98-4de6-a363-e6138df3efe2","role":"authenticated"}', true);
  v_out := v_out || jsonb_build_object('barista_can_read', (public.shop_billing_overview('subtest')) is not null);
  begin
    perform public.shop_request_subscription('subtest', 'monthly', null, null, null);
    v_barista_note := 'ALLOWED (wrong)';
  exception when others then
    v_barista_note := sqlerrm;
  end;
  v_out := v_out || jsonb_build_object('barista_request', v_barista_note);

  -- 4. the platform owner sees the request and confirms it
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select count(*) into v_pending from public.platform_pending_payments() p where p.shop_id = 'subtest';
  v_out := v_out || jsonb_build_object('platform_pending', v_pending);

  select public.platform_confirm_payment(p.payment_id) into v_conf
    from public.platform_pending_payments() p
   where p.shop_id = 'subtest';
  v_out := v_out || jsonb_build_object('confirm', v_conf);

  select s.subscription_status, s.subscription_due_on into v_status, v_due
    from public.shops s where s.id = 'subtest';
  v_out := v_out || jsonb_build_object(
    'after_confirm', jsonb_build_object('status', v_status, 'due_on', v_due),
    'due_is_a_full_year_from_payment', v_due = (v_today + interval '12 months')::date
  );

  select to_jsonb(p) into v_pay from public.shop_subscription_payments p where p.shop_id = 'subtest';
  v_out := v_out || jsonb_build_object('payment_row', v_pay);
  v_out := v_out || jsonb_build_object('history', (
    select jsonb_agg(jsonb_build_object('status', e.status, 'reason', e.reason, 'plan', e.plan_code, 'amount', e.amount_egp, 'due', e.due_on))
      from public.shop_subscription_events e where e.shop_id = 'subtest'));

  -- 5. a plan that ran out is marked expired, and the shop keeps taking orders
  update public.shops set subscription_due_on = v_today - 10 where id = 'subtest';
  perform public.shop_subscription_expire_overdue();
  select s.subscription_status into v_status from public.shops s where s.id = 'subtest';
  v_out := v_out || jsonb_build_object('status_when_overdue', v_status);

  insert into public.orders (id, public_token, display_code, shop_id, status, total_amount, delivery_fee, delivery_confirmed)
  values (gen_random_uuid(), gen_random_uuid(), 'T1', 'subtest', 'new', 100, 0, false);
  select count(*) into v_orders from public.orders where shop_id = 'subtest';
  v_out := v_out || jsonb_build_object('orders_while_expired', v_orders);

  -- 6. a suspended shop still refuses an order
  update public.shops set subscription_status = 'suspended' where id = 'subtest';
  begin
    insert into public.orders (id, public_token, display_code, shop_id, status, total_amount, delivery_fee, delivery_confirmed)
    values (gen_random_uuid(), gen_random_uuid(), 'T2', 'subtest', 'new', 100, 0, false);
    v_suspended_note := 'ALLOWED (wrong)';
  exception when others then
    v_suspended_note := sqlerrm;
  end;
  v_out := v_out || jsonb_build_object('order_while_suspended', v_suspended_note);

  -- 7. the period arithmetic, including the ends of months
  v_out := v_out || jsonb_build_object(
    'jan31_plus_one_month', public.shop_next_due_date('2027-01-31'::date, 1),
    'leap_day_plus_a_year', public.shop_next_due_date('2028-02-29'::date, 12),
    'today_plus_a_year', public.shop_next_due_date(v_today, 12)
  );

  raise exception 'SMOKE %', jsonb_pretty(v_out);
end;
$$;
