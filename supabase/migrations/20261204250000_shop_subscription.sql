-- 20261204250000_shop_subscription.sql
--
-- Per-shop subscription state, changed only by a platform admin.
--
-- Additive: four columns on shops (one with a default, three nullable), one history table,
-- four functions and one trigger. Nothing is dropped, no row is deleted, and a suspended
-- shop keeps every row it had: reactivating only flips the state back.
--
-- The refusal lives in the database, not in the app: a BEFORE INSERT trigger on public.orders
-- raises for a shop whose subscription is not active, so every path that could create an order
-- (the customer RPC, a direct insert, a script) is refused, not just the ones the UI hides.

-- A. the state on the shop
alter table public.shops add column if not exists subscription_status text not null default 'active';
alter table public.shops add column if not exists subscription_changed_at timestamptz;
alter table public.shops add column if not exists subscription_changed_by uuid;
alter table public.shops add column if not exists subscription_note text;

alter table public.shops drop constraint if exists shops_subscription_status_check;
alter table public.shops add constraint shops_subscription_status_check
  check (subscription_status in ('active', 'suspended'));

-- B. the history: every change, who made it and when
create table if not exists public.shop_subscription_events (
  id bigserial primary key,
  shop_id text not null references public.shops(id) on delete cascade,
  status text not null,
  previous_status text,
  note text,
  changed_by uuid,
  changed_by_email text,
  changed_at timestamptz not null default now()
);

create index if not exists shop_subscription_events_shop_idx
  on public.shop_subscription_events (shop_id, changed_at desc);

alter table public.shop_subscription_events enable row level security;

drop policy if exists shop_subscription_events_admin_read on public.shop_subscription_events;
create policy shop_subscription_events_admin_read on public.shop_subscription_events
  for select to authenticated using (public.am_i_platform_admin());

grant select on public.shop_subscription_events to authenticated;
grant all on public.shop_subscription_events to service_role;
grant usage, select on sequence public.shop_subscription_events_id_seq to service_role;

-- C. change the state (platform admin only)
create or replace function public.platform_set_shop_subscription(
  p_shop_id text,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_email text;
begin
  perform public.assert_platform_admin();

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'bad_status' using hint = 'active or suspended';
  end if;

  select s.subscription_status into v_previous
    from public.shops s where s.id = p_shop_id
    for update;

  if v_previous is null then
    raise exception 'shop_not_found';
  end if;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = p_status,
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = v_note
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email)
  values
    (p_shop_id, p_status, v_previous, v_note, auth.uid(), v_email);

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', p_status,
    'previous_status', v_previous,
    'changed_at', now(),
    'changed_by_email', v_email
  );
end;
$function$;

revoke all on function public.platform_set_shop_subscription(text, text, text) from public, anon;
grant execute on function public.platform_set_shop_subscription(text, text, text) to authenticated, service_role;

-- D. the state of every shop, for the dashboard
create or replace function public.platform_shop_subscription_state()
returns table (
  shop_id text,
  status text,
  changed_at timestamptz,
  changed_by_email text,
  note text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id,
           s.subscription_status,
           s.subscription_changed_at,
           (select u.email::text from auth.users u where u.id = s.subscription_changed_by),
           s.subscription_note
      from public.shops s
     order by s.id;
end;
$function$;

revoke all on function public.platform_shop_subscription_state() from public, anon;
grant execute on function public.platform_shop_subscription_state() to authenticated, service_role;

-- E. one shop's history, newest first
create or replace function public.platform_shop_subscription_history(p_shop_id text)
returns table (
  status text,
  previous_status text,
  note text,
  changed_by_email text,
  changed_at timestamptz
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select e.status, e.previous_status, e.note, e.changed_by_email, e.changed_at
      from public.shop_subscription_events e
     where e.shop_id = p_shop_id
     order by e.changed_at desc
     limit 50;
end;
$function$;

revoke all on function public.platform_shop_subscription_history(text) from public, anon;
grant execute on function public.platform_shop_subscription_history(text) to authenticated, service_role;

-- F. the state a customer page may read, by slug (the customer is not signed in)
create or replace function public.get_shop_state_by_slug(p_slug text)
returns jsonb
language sql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'shop_id', s.id,
    'subscription_status', s.subscription_status,
    'subscription_changed_at', s.subscription_changed_at,
    'subscription_note', s.subscription_note,
    'is_active', s.is_active
  )
  from public.shops s
  where s.id = p_slug;
$function$;

revoke all on function public.get_shop_state_by_slug(text) from public;
grant execute on function public.get_shop_state_by_slug(text) to anon, authenticated, service_role;

-- G. no order may be created for a shop that is not active
create or replace function public.orders_refuse_suspended_shop()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_status text;
begin
  select s.subscription_status into v_status from public.shops s where s.id = new.shop_id;

  if v_status is distinct from 'active' then
    raise exception 'shop_suspended'
      using errcode = '23514',
            hint = 'اشتراك المحل موقوف: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  return new;
end;
$function$;

drop trigger if exists orders_refuse_suspended_shop on public.orders;
create trigger orders_refuse_suspended_shop
  before insert on public.orders
  for each row execute function public.orders_refuse_suspended_shop();
