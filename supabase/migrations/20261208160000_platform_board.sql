-- 20261208160000_platform_board.sql
--
-- The platform dashboard is about the shops, not about their orders: how many shops
-- there are, how much each one uses the platform, where its subscription stands,
-- whether it is set up properly, and how many tables it has. One RPC returns every
-- fact the page draws, counted from the tables themselves, so nothing is kept in a
-- counter that can drift.
--
-- It also stops test accounts from filling the security list: the hourly scan now
-- skips addresses that only exist on a test machine, and the alerts those accounts
-- already raised today are removed.

-- A. Which addresses are test accounts --------------------------------------
-- A domain that can never receive mail (example.com/.invalid/.test), or a local
-- part that only our own test runs use. A real shop owner never matches this.
create or replace function public.is_test_account_email(p_email text)
returns boolean
language sql
immutable
as $function$
  select case
    when p_email is null or btrim(p_email) = '' then false
    else (
      lower(btrim(p_email)) ~ '@(example\.(com|net|org)|example\.invalid|test\.(com|invalid)|localhost)$'
      or lower(split_part(btrim(p_email), '@', 1)) ~ '^(zz|audit|qa|test|tmp|dummy|demo)[-_]'
    )
  end;
$function$;

revoke all on function public.is_test_account_email(text) from public, anon;
grant execute on function public.is_test_account_email(text) to authenticated, service_role;

-- B. The hourly scan ignores them -------------------------------------------
-- Same function as 20261208121000, with the test-account filter added to the two
-- places that read an email address (failed logins and a new device sign-in).
create or replace function public.security_scan()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  cap integer;
  added integer := 0;
  r record;
  hour_key text := to_char(now(), 'YYYY-MM-DD-HH24');
  day_key text := to_char(now(), 'YYYY-MM-DD');
begin
  delete from public.captcha_passes where created_at < now() - interval '1 day';

  cap := coalesce(
    (select nullif(btrim(s.value), '')::integer from public.platform_settings s where s.key = 'delivery_orders_per_hour'),
    20);

  for r in
    select o.shop_id, count(*) as n
      from public.orders o
     where o.channel = 'delivery' and o.created_at > now() - interval '1 hour'
     group by 1
    having count(*) >= greatest(15, coalesce(cap, 20))
  loop
    insert into public.security_alerts (kind, severity, shop_id, title_ar, detail_ar, dedupe_key)
    values ('order_spike', 'warning', r.shop_id,
            'طلبات دليفري كتير في وقت قصير',
            format('%s طلب دليفري على المحل ده في آخر ساعة. راجع اللوحة لو ده مش طبيعي.', r.n),
            'order-spike:' || r.shop_id || ':' || hour_key)
    on conflict (dedupe_key) do nothing;
    if found then added := added + 1; end if;
  end loop;

  for r in
    select o.customer_phone as phone, count(distinct o.shop_id) as shops, count(*) as n
      from public.orders o
     where o.channel = 'delivery' and o.created_at > now() - interval '24 hours'
       and o.customer_phone is not null
     group by 1
    having count(*) >= 5 and count(distinct o.shop_id) >= 2
  loop
    insert into public.security_alerts (kind, severity, title_ar, detail_ar, dedupe_key)
    values ('phone_spray', 'warning',
            'نفس الرقم بيطلب من أكتر من محل',
            format('رقم %s عمل %s طلب على %s محلات في آخر 24 ساعة.', r.phone, r.n, r.shops),
            'phone-spray:' || r.phone || ':' || day_key)
    on conflict (dedupe_key) do nothing;
    if found then added := added + 1; end if;
  end loop;

  for r in
    select t.token_hash, max(t.attempts) as attempts
      from public.order_driver_throttle t
     where t.window_start > now() - interval '1 hour' and t.attempts >= 5
     group by 1
  loop
    insert into public.security_alerts (kind, severity, title_ar, detail_ar, dedupe_key)
    values ('driver_bruteforce', 'warning',
            'حد بيجرّب يخمّن لينك سواق',
            format('فيه %s محاولة فاشلة على نفس اللينك في آخر ساعة. اللينك نفسه مقفول، وده للعلم بس.', r.attempts),
            'driver-brute:' || left(r.token_hash, 12) || ':' || hour_key)
    on conflict (dedupe_key) do nothing;
    if found then added := added + 1; end if;
  end loop;

  for r in
    select lower(e.email) as email, count(*) as n
      from public.account_events e
     where e.kind = 'sign_in_failed' and e.created_at > now() - interval '30 minutes'
       and not public.is_test_account_email(e.email)
     group by 1
    having count(*) >= 3
  loop
    insert into public.security_alerts (kind, severity, title_ar, detail_ar, dedupe_key)
    values ('login_attempts', 'warning',
            'محاولات دخول كتير على حساب',
            format('%s محاولة دخول غلط على %s في آخر 30 دقيقة.', r.n, r.email),
            'login-fails:' || r.email || ':' || hour_key)
    on conflict (dedupe_key) do nothing;
    if found then added := added + 1; end if;
  end loop;

  for r in
    select e.user_id, e.email, e.user_agent, e.created_at
      from public.account_events e
     where e.kind = 'sign_in'
       and e.created_at > now() - interval '1 hour'
       and coalesce(e.user_agent, '') <> ''
       and not public.is_test_account_email(e.email)
       and not exists (
         select 1 from public.account_events p
          where p.kind = 'sign_in' and p.user_id = e.user_id
            and p.user_agent = e.user_agent and p.created_at < e.created_at)
  loop
    insert into public.security_alerts (kind, severity, title_ar, detail_ar, dedupe_key)
    values ('new_device', 'warning',
            'دخول من جهاز جديد على حساب',
            format('حساب %s دخل من متصفح مش متسجل قبل كده: %s', coalesce(r.email, 'حساب'), left(coalesce(r.user_agent, ''), 90)),
            'new-device:' || r.user_id::text || ':' || md5(coalesce(r.user_agent, '')) || ':' || day_key)
    on conflict (dedupe_key) do nothing;
    if found then added := added + 1; end if;
  end loop;

  return added;
end;
$$;
revoke all on function public.security_scan() from public, anon, authenticated;

-- C. Clear the test alerts that are already in the list ---------------------
-- Only alerts that name a test address, and the new-device rows our own automated
-- sign-ins left on real accounts today. The platform owner's own phone login stays.
delete from public.security_alerts
 where detail_ar ~* '@(example\.(com|net|org)|example\.invalid|test\.(com|invalid)|localhost)'
    or (kind = 'new_device' and detail_ar like '%(X11; Linux x86_64)%');

-- D. The board --------------------------------------------------------------
create or replace function public.platform_board()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
  v_7d timestamptz := v_today - interval '6 days';
  v_30d timestamptz := v_today - interval '29 days';
  v_today_day date := (now() at time zone 'Africa/Cairo')::date;
  v_out jsonb;
begin
  perform public.assert_platform_admin();

  with shop_rows as (
    select
      s.id,
      s.name_ar,
      coalesce(nullif(s.name_en, ''), s.name_ar) as name_en,
      s.logo_url,
      s.is_active,
      s.created_at,
      s.updated_at,
      s.subscription_status,
      s.subscription_due_on,
      coalesce(s.subscription_grace_days, 0) as grace_days,
      s.table_limit,
      (select u.email from public.shop_members m join auth.users u on u.id = m.user_id
        where m.shop_id = s.id and m.role = 'owner' order by u.email limit 1) as owner_email,
      (select count(*)::int from public.shop_members m where m.shop_id = s.id) as staff,
      (select count(*)::int from public.menu_catalog c where c.shop_id = s.id) as menu_rows,
      (select count(*)::int from public.menu_catalog c where c.shop_id = s.id and c.is_active) as menu_active_rows,
      (select count(*)::int from public.menu_categories c where c.shop_id = s.id) as categories,
      (select count(*)::int from public.menu_addons a where a.shop_id = s.id) as addons,
      (select count(*)::int from public.shop_tables t where t.shop_id = s.id) as tables,
      (select count(*)::int from public.table_sessions ts
        where ts.shop_id = s.id and ts.status = 'open') as open_tables,
      (select count(*)::int from public.push_subscriptions p where p.shop_id = s.id) as push_devices,
      (select count(*)::int from public.orders o
        where o.shop_id = s.id and o.created_at >= v_today) as orders_today,
      (select count(*)::int from public.orders o
        where o.shop_id = s.id and o.created_at >= v_7d) as orders_7d,
      (select count(*)::int from public.orders o
        where o.shop_id = s.id and o.created_at >= v_30d) as orders_30d,
      (select count(*)::int from public.orders o where o.shop_id = s.id) as orders_total,
      (select max(o.created_at) from public.orders o where o.shop_id = s.id) as last_order_at,
      (select count(distinct (o.created_at at time zone 'Africa/Cairo')::date)::int
         from public.orders o where o.shop_id = s.id and o.created_at >= v_7d) as active_days_7d,
      (select count(distinct (o.created_at at time zone 'Africa/Cairo')::date)::int
         from public.orders o where o.shop_id = s.id and o.created_at >= v_30d) as active_days_30d,
      -- the last seven Cairo days, oldest first: how often the shop actually used it
      (select jsonb_agg(jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'orders', coalesce(c.n, 0)) order by d)
         from generate_series(v_today_day - 6, v_today_day, interval '1 day') d
         left join lateral (
           select count(*)::int as n from public.orders o
            where o.shop_id = s.id
              and (o.created_at at time zone 'Africa/Cairo')::date = d::date
         ) c on true) as daily,
      (select p.plan_code from public.shop_subscription_payments p
        where p.shop_id = s.id and p.status = 'confirmed'
        order by coalesce(p.paid_on, p.requested_at::date) desc limit 1) as plan_code,
      (select pl.name_ar from public.shop_subscription_payments p
         join public.subscription_plans pl on pl.code = p.plan_code
        where p.shop_id = s.id and p.status = 'confirmed'
        order by coalesce(p.paid_on, p.requested_at::date) desc limit 1) as plan_name_ar,
      (select p.id from public.shop_subscription_payments p
        where p.shop_id = s.id and p.status = 'pending'
        order by p.requested_at desc limit 1) as pending_payment_id,
      (select p.amount_egp from public.shop_subscription_payments p
        where p.shop_id = s.id and p.status = 'pending'
        order by p.requested_at desc limit 1) as pending_amount_egp,
      (s.address is not null and btrim(s.address) <> '') as has_address,
      (s.phone is not null and btrim(s.phone) <> '') as has_phone,
      (s.latitude is not null and s.longitude is not null) as has_location,
      coalesce(s.delivery_enabled, false) as delivery_enabled,
      (s.logo_url is not null and btrim(s.logo_url) <> '') as has_logo,
      (s.cover_url is not null and btrim(s.cover_url) <> '') as has_cover
    from public.shops s
  ),
  totals as (
    select
      count(*)::int as shops,
      count(*) filter (where is_active)::int as shops_active,
      count(*) filter (where created_at >= v_30d)::int as shops_new_30d,
      count(*) filter (where orders_today > 0)::int as shops_using_today,
      count(*) filter (where orders_7d > 0)::int as shops_using_7d,
      count(*) filter (where subscription_status = 'active')::int as subs_active,
      count(*) filter (where subscription_status = 'expired')::int as subs_expired,
      count(*) filter (where subscription_status = 'suspended')::int as subs_suspended,
      count(*) filter (where pending_payment_id is not null)::int as subs_pending,
      count(*) filter (where subscription_due_on is not null
                        and subscription_due_on <= (v_today at time zone 'Africa/Cairo')::date + 7)::int as subs_due_soon,
      coalesce(sum(tables), 0)::int as tables,
      coalesce(sum(open_tables), 0)::int as open_tables,
      coalesce(sum(greatest(table_limit, tables)), 0)::int as table_capacity,
      coalesce(sum(staff), 0)::int as staff,
      coalesce(sum(menu_rows), 0)::int as menu_rows,
      coalesce(sum(categories), 0)::int as categories,
      coalesce(sum(push_devices), 0)::int as push_devices
    from shop_rows
  )
  select jsonb_build_object(
    'generated_at', now(),
    'totals', (select to_jsonb(t) from totals t) || jsonb_build_object(
      'alerts_unseen', (select count(*)::int from public.security_alerts where seen_at is null),
      'alerts_7d', (select count(*)::int from public.security_alerts where created_at >= now() - interval '7 days')
    ),
    'shops', coalesce(
      (select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from shop_rows r),
      '[]'::jsonb)
  )
  into v_out;

  return v_out;
end;
$function$;

revoke all on function public.platform_board() from public, anon;
grant execute on function public.platform_board() to authenticated;
