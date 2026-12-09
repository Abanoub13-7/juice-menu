-- A sign-in alert now carries the account and the browser string as their own columns,
-- so the panel can print one short row (account, device, how long ago) and keep the raw
-- user-agent behind a tap instead of inside a sentence.
alter table public.security_alerts add column if not exists email text;
alter table public.security_alerts add column if not exists user_agent text;

-- The alerts already on the table put both inside the sentence; take them back out.
update public.security_alerts a
   set email = parsed.groups[1],
       user_agent = parsed.groups[2]
  from (
    select id, regexp_match(detail_ar, '^حساب (.*) دخل من متصفح مش متسجل قبل كده: (.*)$') as groups
      from public.security_alerts
     where kind = 'new_device' and email is null and user_agent is null
  ) parsed
 where a.id = parsed.id
   and parsed.groups is not null;

CREATE OR REPLACE FUNCTION public.security_scan()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
    insert into public.security_alerts (kind, severity, title_ar, detail_ar, dedupe_key, email, user_agent)
    values ('new_device', 'warning',
            'دخول من جهاز جديد على حساب',
            format('حساب %s دخل من متصفح مش متسجل قبل كده.', coalesce(r.email, 'حساب')),
            'new-device:' || r.user_id::text || ':' || md5(coalesce(r.user_agent, '')) || ':' || day_key,
            r.email, r.user_agent)
    on conflict (dedupe_key) do nothing;
    if found then added := added + 1; end if;
  end loop;

  return added;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_security_alerts(p_limit integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  rows jsonb;
  unseen integer;
begin
  perform public.assert_platform_admin();
  perform public.security_scan();
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'kind', a.kind, 'severity', a.severity, 'shop_id', a.shop_id,
           'title', a.title_ar, 'detail', a.detail_ar,
           'email', a.email, 'user_agent', a.user_agent,
           'created_at', a.created_at, 'seen', a.seen_at is not null) order by a.created_at desc), '[]'::jsonb)
    into rows
    from (select * from public.security_alerts order by created_at desc limit greatest(1, least(coalesce(p_limit, 30), 100))) a;
  select count(*) into unseen from public.security_alerts where seen_at is null;
  return jsonb_build_object('alerts', rows, 'unseen', unseen);
end;
$function$
;


revoke all on function public.security_scan() from public, anon, authenticated;
revoke all on function public.platform_security_alerts(integer) from public, anon;
grant execute on function public.platform_security_alerts(integer) to authenticated;
