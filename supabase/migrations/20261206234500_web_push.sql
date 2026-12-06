-- Push notifications for online orders.
--
-- The order arrives on the staff phone even with the site closed. Three pieces:
-- a subscription per device per shop, a trigger on a new delivery order that calls
-- the site's own route, and that route talking to the browser's push service.
--
-- The route is not signed in as anybody: it is called by the database, and it proves
-- itself with a shared secret that lives only in `push_config` (provisioned once,
-- never in this file, never in the repo). The same row holds the VAPID key pair, so
-- the private key never leaves the database and the browser only ever gets the public
-- one. Every function below refuses without that secret.

create table if not exists public.push_config (
  id boolean primary key default true check (id),
  webhook_secret text not null,
  vapid_public_key text not null,
  vapid_private_key text not null,
  site_url text not null
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  shop_id text not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  user_agent text
);
create index if not exists idx_push_subscriptions_shop on public.push_subscriptions (shop_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- The membership test the policies below need. It has to be security definer:
-- `shop_members` has RLS on and no policy, so a policy that reads it directly would
-- see nothing and refuse every insert. Callable by a signed-in user only.
create or replace function public.is_shop_staff(p_shop_id text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null
     and (
       public.am_i_platform_admin()
       or exists (
         select 1 from public.shop_members m
          where m.shop_id = p_shop_id and m.user_id = auth.uid()
       )
     );
$$;
revoke all on function public.is_shop_staff(text) from public, anon;
grant execute on function public.is_shop_staff(text) to authenticated;

drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
create policy push_subscriptions_insert_own on public.push_subscriptions
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_shop_staff(push_subscriptions.shop_id));

drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
create policy push_subscriptions_update_own on public.push_subscriptions
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_shop_staff(push_subscriptions.shop_id));

drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

-- One row per order that has been handed to the route, so a retried webhook or a
-- double insert never rings the phone twice.
create table if not exists public.push_deliveries (
  order_id uuid primary key references public.orders(id) on delete cascade,
  claimed_at timestamptz not null default now()
);
alter table public.push_deliveries enable row level security;
revoke all on public.push_deliveries from anon, authenticated;

/** The secret check every route-facing function makes. */
create or replace function public.push_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.push_config c where c.id and c.webhook_secret = p_secret);
$$;
revoke all on function public.push_secret_ok(text) from public, anon, authenticated;

/** Claimed once per order: `first` is true only for the call that actually inserted. */
create or replace function public.push_claim_order(p_secret text, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_first integer := 0;
  v_row record;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  if p_order_id is null then return null; end if;

  select o.display_code, o.total_amount, o.shop_id
    into v_row
    from public.orders o
   where o.id = p_order_id;
  if v_row is null then return null; end if;

  insert into public.push_deliveries (order_id) values (p_order_id)
  on conflict (order_id) do nothing;
  get diagnostics v_first = row_count;

  return jsonb_build_object(
    'first', v_first > 0,
    'code', v_row.display_code,
    'total', v_row.total_amount,
    'shop_id', v_row.shop_id
  );
end;
$$;

/** Everything needed to talk to the push service, and only with the secret. */
create or replace function public.push_vapid(p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_row record;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  select c.vapid_public_key, c.vapid_private_key into v_row from public.push_config c where c.id;
  return jsonb_build_object('public_key', v_row.vapid_public_key, 'private_key', v_row.vapid_private_key);
end;
$$;

create or replace function public.push_subscriptions_for_shop(p_secret text, p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_out jsonb;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into v_out
    from public.push_subscriptions s
   where s.shop_id = p_shop_id;
  return v_out;
end;
$$;

/** A dead endpoint is deleted, not retried forever. */
create or replace function public.push_prune_endpoint(p_secret text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.push_secret_ok(p_secret) then return; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;

revoke all on function public.push_claim_order(text, uuid) from public;
revoke all on function public.push_vapid(text) from public;
revoke all on function public.push_subscriptions_for_shop(text, text) from public;
revoke all on function public.push_prune_endpoint(text, text) from public;
grant execute on function public.push_claim_order(text, uuid) to anon, authenticated;
grant execute on function public.push_vapid(text) to anon, authenticated;
grant execute on function public.push_subscriptions_for_shop(text, text) to anon, authenticated;
grant execute on function public.push_prune_endpoint(text, text) to anon, authenticated;

/** The order that makes the phone ring: an online order, the moment it is placed. */
create or replace function public.notify_new_delivery_order()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare cfg record;
begin
  if new.channel is distinct from 'delivery' then return null; end if;
  select c.webhook_secret, c.site_url into cfg from public.push_config c where c.id;
  if cfg is null then return null; end if;

  perform net.http_post(
    url := cfg.site_url || '/api/push-order',
    body := jsonb_build_object('order_id', new.id),
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', cfg.webhook_secret),
    timeout_milliseconds := 8000
  );
  return null;
end;
$$;

drop trigger if exists trg_notify_new_delivery_order on public.orders;
create trigger trg_notify_new_delivery_order
  after insert on public.orders
  for each row execute function public.notify_new_delivery_order();

revoke all on function public.notify_new_delivery_order() from public, anon, authenticated;
