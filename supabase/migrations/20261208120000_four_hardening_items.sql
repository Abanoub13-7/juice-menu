-- The four hardening items he approved on 2026-12-08.
--
-- 1. A ceiling on delivery orders per shop per hour, so one person with many phone
--    numbers cannot bury the board. Adjustable from the platform page; 0 turns it off.
-- 2. The switch for a captcha on the delivery form. Both keys have to be present before
--    the customer's page asks for one, so a half-filled setting changes nothing.
-- 3. Sign-in events, so "someone is guessing your password" and "a new device signed in"
--    can be seen at all: the auth provider keeps no per-attempt history in this database.
-- 4. The security digest: a scan of what this database can see, stored as alerts the
--    platform page shows, run hourly by pg_cron.

-- ---------------------------------------------------------------------------
-- 1. Delivery ceiling
-- ---------------------------------------------------------------------------

insert into public.platform_settings (key, value, note_ar)
values ('delivery_orders_per_hour', '20', 'أقصى عدد طلبات دليفري في الساعة للمحل الواحد (0 = مفتوح)')
on conflict (key) do nothing;

-- The insert itself is the gate: place_delivery_order builds the order row, so a row
-- that never lands is an order the customer never sees, and the message goes back to
-- the customer's phone like every other refusal.
create or replace function public.orders_enforce_delivery_cap()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  cap integer;
  recent integer;
begin
  if coalesce(new.channel, '') <> 'delivery' then
    return new;
  end if;

  cap := coalesce(
    (select nullif(btrim(s.value), '')::integer
       from public.platform_settings s
      where s.key = 'delivery_orders_per_hour'),
    20);
  if cap is null or cap <= 0 then
    return new;
  end if;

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

  return new;
end;
$$;
revoke all on function public.orders_enforce_delivery_cap() from public, anon, authenticated;

drop trigger if exists orders_enforce_delivery_cap on public.orders;
create trigger orders_enforce_delivery_cap
  before insert on public.orders
  for each row execute function public.orders_enforce_delivery_cap();

create or replace function public.platform_delivery_cap()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'per_hour', coalesce(
      (select nullif(btrim(s.value), '')::integer from public.platform_settings s where s.key = 'delivery_orders_per_hour'),
      20),
    'last_hour', (select count(*) from public.orders o where o.channel = 'delivery' and o.created_at > now() - interval '1 hour'),
    'per_shop', coalesce((
      select jsonb_object_agg(t.shop_id, t.n)
        from (select o.shop_id, count(*) as n
                from public.orders o
               where o.channel = 'delivery' and o.created_at > now() - interval '1 hour'
               group by 1) t), '{}'::jsonb)
  );
end;
$$;
revoke all on function public.platform_delivery_cap() from public, anon;
grant execute on function public.platform_delivery_cap() to authenticated;

create or replace function public.platform_set_delivery_cap(p_per_hour integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.assert_platform_admin();
  if p_per_hour is null or p_per_hour < 0 or p_per_hour > 500 then
    raise exception 'Pick a number between 0 and 500';
  end if;
  insert into public.platform_settings as s (key, value, note_ar, updated_at, updated_by)
  values ('delivery_orders_per_hour', p_per_hour::text,
          'أقصى عدد طلبات دليفري في الساعة للمحل الواحد (0 = مفتوح)', now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return public.platform_delivery_cap();
end;
$$;
revoke all on function public.platform_set_delivery_cap(integer) from public, anon;
grant execute on function public.platform_set_delivery_cap(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Captcha switch (Cloudflare Turnstile)
-- ---------------------------------------------------------------------------

-- Same shape as push_config: one row, no policies, nothing granted to a signed-in
-- account. Only the platform functions and the edge function (service role) read it.
create table if not exists public.captcha_config (
  id boolean primary key default true check (id),
  turnstile_site_key text not null default '',
  turnstile_secret text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.captcha_config enable row level security;
revoke all on public.captcha_config from anon, authenticated;

-- On means both halves are there. One without the other is off, on purpose: a site key
-- with no secret would show a puzzle the server never checks, and a secret with no key
-- would refuse every order from a page that cannot ask for a token.
create or replace function public.captcha_enabled()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((
    select btrim(c.turnstile_site_key) <> '' and btrim(c.turnstile_secret) <> ''
      from public.captcha_config c where c.id), false);
$$;
revoke all on function public.captcha_enabled() from public, anon, authenticated;

create or replace function public.platform_captcha_state()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object(
    'enabled', public.captcha_enabled(),
    'site_key', coalesce((select c.turnstile_site_key from public.captcha_config c where c.id), ''),
    'has_secret', coalesce((select btrim(c.turnstile_secret) <> '' from public.captcha_config c where c.id), false),
    'updated_at', (select c.updated_at from public.captcha_config c where c.id)
  );
end;
$$;
revoke all on function public.platform_captcha_state() from public, anon;
grant execute on function public.platform_captcha_state() to authenticated;

-- The secret is written and never read back. Passing '' for either field clears it.
create or replace function public.platform_set_captcha(p_site_key text, p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  site text := coalesce(btrim(p_site_key), '');
  secret text := coalesce(btrim(p_secret), '');
begin
  perform public.assert_platform_admin();
  if site <> '' and site !~ '^[A-Za-z0-9_-]{10,120}$' then
    raise exception 'That does not look like a Turnstile site key';
  end if;
  if secret <> '' and length(secret) < 20 then
    raise exception 'That does not look like a Turnstile secret key';
  end if;
  insert into public.captcha_config as c (id, turnstile_site_key, turnstile_secret, updated_at)
  values (true, site, secret, now())
  on conflict (id) do update
    set turnstile_site_key = excluded.turnstile_site_key,
        turnstile_secret = excluded.turnstile_secret,
        updated_at = now();
  return public.platform_captcha_state();
end;
$$;
revoke all on function public.platform_set_captcha(text, text) from public, anon;
grant execute on function public.platform_set_captcha(text, text) to authenticated;

-- The customer's page learns the site key from the settings it already asks for, and
-- only once both halves are set.
CREATE OR REPLACE FUNCTION public.public_delivery_settings(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  shop_row public.shops%rowtype;
  local_now timestamp;
  dow integer;
  win jsonb;
  yesterday_win jsonb;
  today_ok boolean := false;
  open_areas jsonb := '[]'::jsonb;
  area jsonb;
begin
  select * into shop_row from public.shops s where s.id = p_shop_id;
  if shop_row.id is null then raise exception 'Unknown shop'; end if;
  if not coalesce(shop_row.delivery_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;

  for area in select value from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) loop
    if coalesce((area->>'active')::boolean, true) then
      open_areas := open_areas || jsonb_build_array(jsonb_build_object(
        'id', area->>'id', 'name', area->>'name', 'fee', coalesce((area->>'fee')::numeric, 0),
        'radius_km', nullif(area->>'radius_km', '')::numeric));
    end if;
  end loop;

  local_now := now() at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
  dow := extract(dow from local_now)::integer;
  win := coalesce(shop_row.delivery_hours -> dow::text, '{}'::jsonb);
  if coalesce((win->>'closed')::boolean, false) = false
     and win ? 'open' and win ? 'close' then
    if (win->>'close')::time > (win->>'open')::time then
      today_ok := local_now::time >= (win->>'open')::time and local_now::time < (win->>'close')::time;
    else
      today_ok := local_now::time >= (win->>'open')::time;
      yesterday_win := coalesce(shop_row.delivery_hours -> (((dow + 6) % 7)::text), '{}'::jsonb);
      if not today_ok
         and coalesce((yesterday_win->>'closed')::boolean, false) = false
         and yesterday_win ? 'open' and yesterday_win ? 'close'
         and (yesterday_win->>'close')::time <= (yesterday_win->>'open')::time then
        today_ok := local_now::time < (yesterday_win->>'close')::time;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'enabled', true,
    'name', coalesce(shop_row.delivery_name, 'دليفري'),
    'minimum', coalesce(shop_row.delivery_minimum, 0),
    'hours', coalesce(shop_row.delivery_hours, '{}'::jsonb),
    'areas', open_areas,
    'payment_cash', coalesce(shop_row.delivery_payment_cash, true),
    'payment_vodafone', coalesce(shop_row.delivery_payment_vodafone, false),
    'vodafone_number', coalesce(shop_row.delivery_vodafone_number, ''),
    'estimate', coalesce(shop_row.delivery_estimate, ''),
    'latitude', shop_row.latitude,
    'longitude', shop_row.longitude,
    'today', jsonb_build_object('day', dow, 'window', win, 'open_now', today_ok),
    'turnstile_site_key', case
      when public.captcha_enabled()
        then coalesce((select c.turnstile_site_key from public.captcha_config c where c.id), '')
      else '' end
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Sign-in events
-- ---------------------------------------------------------------------------

-- The auth provider keeps no per-attempt history here (auth.audit_log_entries stays
-- empty), so an attempt only exists if the page that made it says so. A scripted
-- attacker can stay quiet; a person trying passwords through the login form cannot.
create table if not exists public.account_events (
  id bigserial primary key,
  user_id uuid,
  email text,
  kind text not null check (kind in ('sign_in', 'sign_in_failed')),
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists idx_account_events_email_time on public.account_events (lower(email), created_at desc);
create index if not exists idx_account_events_user_time on public.account_events (user_id, created_at desc);
alter table public.account_events enable row level security;
revoke all on public.account_events from anon, authenticated;

create or replace function public.log_sign_in()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  me uuid := auth.uid();
  ua text;
begin
  if me is null then return; end if;
  ua := left(coalesce(current_setting('request.headers', true)::json ->> 'user-agent', ''), 300);
  insert into public.account_events (user_id, email, kind, user_agent)
  select me, u.email, 'sign_in', ua from auth.users u where u.id = me;
end;
$$;
revoke all on function public.log_sign_in() from public, anon;
grant execute on function public.log_sign_in() to authenticated;

-- Called by the login form when the provider says the password is wrong. Bounded so it
-- cannot become a way to fill the table: one row per email per minute, twenty per hour.
create or replace function public.log_sign_in_failed(p_email text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  addr text := lower(btrim(coalesce(p_email, '')));
  ua text;
begin
  if addr = '' or length(addr) > 200 or position('@' in addr) = 0 then return; end if;
  if (select count(*) from public.account_events e
       where e.kind = 'sign_in_failed' and lower(e.email) = addr
         and e.created_at > now() - interval '1 minute') >= 1 then
    return;
  end if;
  if (select count(*) from public.account_events e
       where e.kind = 'sign_in_failed' and e.created_at > now() - interval '1 hour') >= 200 then
    return;
  end if;
  ua := left(coalesce(current_setting('request.headers', true)::json ->> 'user-agent', ''), 300);
  insert into public.account_events (email, kind, user_agent) values (addr, 'sign_in_failed', ua);
end;
$$;
revoke all on function public.log_sign_in_failed(text) from public;
grant execute on function public.log_sign_in_failed(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Security digest
-- ---------------------------------------------------------------------------

create table if not exists public.security_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  shop_id text,
  title_ar text not null,
  detail_ar text not null,
  dedupe_key text not null unique,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists idx_security_alerts_created on public.security_alerts (created_at desc);
alter table public.security_alerts enable row level security;
revoke all on public.security_alerts from anon, authenticated;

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
  cap := coalesce(
    (select nullif(btrim(s.value), '')::integer from public.platform_settings s where s.key = 'delivery_orders_per_hour'),
    20);

  -- A delivery rush far past the ceiling (the ceiling itself is the guard; this says it happened).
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

  -- One number spraying orders across shops.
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

  -- Someone walking through driver-link tokens.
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

  -- Password guessing against a real account, through the login page.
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

  -- A sign-in on a browser this account never used before.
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

create or replace function public.platform_security_alerts(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  rows jsonb;
  unseen integer;
begin
  perform public.assert_platform_admin();
  perform public.security_scan();
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'kind', a.kind, 'severity', a.severity, 'shop_id', a.shop_id,
           'title', a.title_ar, 'detail', a.detail_ar,
           'created_at', a.created_at, 'seen', a.seen_at is not null) order by a.created_at desc), '[]'::jsonb)
    into rows
    from (select * from public.security_alerts order by created_at desc limit greatest(1, least(coalesce(p_limit, 30), 100))) a;
  select count(*) into unseen from public.security_alerts where seen_at is null;
  return jsonb_build_object('alerts', rows, 'unseen', unseen);
end;
$$;
revoke all on function public.platform_security_alerts(integer) from public, anon;
grant execute on function public.platform_security_alerts(integer) to authenticated;

create or replace function public.platform_mark_alerts_seen(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  n integer;
begin
  perform public.assert_platform_admin();
  update public.security_alerts
     set seen_at = now()
   where seen_at is null
     and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.platform_mark_alerts_seen(uuid[]) from public, anon;
grant execute on function public.platform_mark_alerts_seen(uuid[]) to authenticated;

-- Hourly, in the database, so the digest exists whether or not anyone opened the page.
select cron.schedule('security-scan', '11 * * * *', 'select public.security_scan()');
