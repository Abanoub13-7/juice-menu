-- Captcha, enforced where the order is actually written.
--
-- A captcha the browser shows and the server ignores is decoration: anyone can call
-- place_delivery_order straight from the API. So the edge function that checks the
-- Turnstile token leaves a one-use pass behind, and the order insert refuses to land
-- without one while the captcha is switched on. With no keys set the whole thing is
-- off and the delivery flow is exactly what it is today.

create table if not exists public.captcha_passes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '5 minutes',
  used_at timestamptz
);
create index if not exists idx_captcha_passes_created on public.captcha_passes (created_at desc);
alter table public.captcha_passes enable row level security;
revoke all on public.captcha_passes from anon, authenticated;

-- The ceiling first (so a flood is stopped before anything else), then the pass.
create or replace function public.orders_enforce_delivery_cap()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  cap integer;
  recent integer;
  pass_id text;
begin
  if coalesce(new.channel, '') <> 'delivery' then
    return new;
  end if;

  cap := coalesce(
    (select nullif(btrim(s.value), '')::integer
       from public.platform_settings s
      where s.key = 'delivery_orders_per_hour'),
    20);
  if cap is not null and cap > 0 then
    -- One shop at a time: two taps in the same second cannot both slip under the line.
    perform pg_advisory_xact_lock(hashtext('delivery-cap:' || new.shop_id));

    select count(*) into recent
      from public.orders o
     where o.shop_id = new.shop_id
       and o.channel = 'delivery'
       and o.created_at > now() - interval '1 hour';

    if recent >= cap then
      raise exception 'This shop has too many delivery orders right now, please try again shortly';
    end if;
  end if;

  -- Switched on means both keys are set; see public.captcha_enabled().
  if public.captcha_enabled() then
    pass_id := coalesce(current_setting('request.headers', true)::json ->> 'x-captcha-pass', '');
    if pass_id = '' then
      raise exception 'Please finish the quick check and try again';
    end if;
    begin
      update public.captcha_passes p
         set used_at = now()
       where p.id = pass_id::uuid
         and p.used_at is null
         and p.expires_at > now();
    exception when invalid_text_representation then
      raise exception 'Please finish the quick check and try again';
    end;
    if not found then
      raise exception 'Please finish the quick check and try again';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.orders_enforce_delivery_cap() from public, anon, authenticated;

-- Housekeeping rides on the hourly scan so a busy day cannot grow the table forever.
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
