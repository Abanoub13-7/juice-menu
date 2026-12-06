-- Driver delivery links.
--
-- The shop owner (or the platform owner) mints one link per online delivery
-- order and sends it to the driver. The driver opens it with no login and sees
-- only that order: the customer's name, a tap-to-call number, what to collect,
-- the address with a map pin, and the items. The driver then marks the order
-- delivered from the page.
--
-- Design notes:
--   * The token is 32 random bytes, URL-safe, and only its SHA-256 hash is
--     stored. The raw token is returned once, when the link is minted, and can
--     never be read back. Two links cannot collide, and a link can only ever
--     resolve to the one order it was minted for.
--   * A link expires 12 hours after it is minted, and is closed the moment the
--     order is delivered. The owner can revoke it, and minting a new one for the
--     same order closes the previous one.
--   * Every driver-side function is SECURITY DEFINER and granted to anon. It
--     takes nothing but the token: no order id, no shop id, so there is no way
--     to walk from one order to another, and no way to list orders.
--   * A per-link throttle bounds repeated guesses against one link. The real
--     protection is the 256-bit token: guessing it is not feasible.
--   * Every driver action is written to order_driver_events with the link that
--     did it, so "who marked this delivered" is answerable later.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.order_driver_links (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  shop_id       text not null,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  revoked_by    uuid,
  first_opened_at timestamptz,
  closed_at     timestamptz
);

create index if not exists order_driver_links_order_idx
  on public.order_driver_links (order_id, created_at desc);

comment on table public.order_driver_links is
  'One row per driver link minted for an online delivery order. Only the hash of the token is kept.';

create table if not exists public.order_driver_events (
  id         bigserial primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  link_id    uuid references public.order_driver_links(id) on delete set null,
  kind       text not null check (kind in ('opened', 'started', 'delivered')),
  at         timestamptz not null default now(),
  actor      text not null default 'driver'
);

create index if not exists order_driver_events_order_idx
  on public.order_driver_events (order_id, at desc);

comment on table public.order_driver_events is
  'What a driver link did to an order, and when. actor is ''driver'' for every row today.';

-- Per-link attempt counter, so one link cannot be hammered.
create table if not exists public.order_driver_throttle (
  token_hash   text primary key,
  window_start timestamptz not null default now(),
  attempts     integer not null default 0
);

comment on table public.order_driver_throttle is
  'Attempts per driver link in a 10 minute window. Service data only.';

alter table public.order_driver_links   enable row level security;
alter table public.order_driver_events  enable row level security;
alter table public.order_driver_throttle enable row level security;

-- No policies at all: only the SECURITY DEFINER functions below touch these.
revoke all on public.order_driver_links    from anon, authenticated;
revoke all on public.order_driver_events   from anon, authenticated;
revoke all on public.order_driver_throttle from anon, authenticated;
revoke all on sequence public.order_driver_events_id_seq from anon, authenticated;

-- The delivery time the owner's views show.
alter table public.orders add column if not exists delivered_at timestamptz;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.driver_token_hash(p_token text)
returns text
language sql
immutable
as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

revoke all on function public.driver_token_hash(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Owner side: mint, revoke, status
-- ---------------------------------------------------------------------------

create or replace function public.create_driver_link(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  o public.orders;
  raw_token text;
  link_id uuid;
  expires timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then
    raise exception 'Order not found';
  end if;

  -- Same rule as the rest of the console: the shop's owner or admin, or the
  -- platform owner inside any shop.
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin']);

  if o.channel is distinct from 'delivery' then
    raise exception 'Only a delivery order gets a driver link';
  end if;
  -- 'new' is allowed: the cashier can prepare the link while still reviewing the
  -- order, and the driver page says the order is not ready yet until it is.
  if o.status not in ('new', 'preparing', 'ready', 'on_the_way') then
    raise exception 'A driver link is only for a live delivery order';
  end if;

  -- One live link per order: minting again closes the previous one.
  update public.order_driver_links
     set closed_at = now(), revoked_by = auth.uid()
   where order_id = o.id and revoked_at is null and closed_at is null;

  raw_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  expires := now() + interval '12 hours';

  insert into public.order_driver_links (order_id, shop_id, token_hash, created_by, expires_at)
  values (o.id, o.shop_id, public.driver_token_hash(raw_token), auth.uid(), expires)
  returning id into link_id;

  return jsonb_build_object(
    'link_id', link_id,
    'token', raw_token,
    'expires_at', expires
  );
end;
$$;

create or replace function public.revoke_driver_link(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  o public.orders;
  n integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then
    raise exception 'Order not found';
  end if;
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin']);

  update public.order_driver_links
     set revoked_at = now(), revoked_by = auth.uid(), closed_at = now()
   where order_id = o.id and revoked_at is null and closed_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- What the order card needs to show: is there a live link, when does it end,
-- and did the driver already open it.
create or replace function public.driver_link_state(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  o public.orders;
  l public.order_driver_links;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then
    raise exception 'Order not found';
  end if;
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin']);

  select * into l
    from public.order_driver_links
   where order_id = o.id and revoked_at is null and closed_at is null and expires_at > now()
   order by created_at desc
   limit 1;

  if l.id is null then
    return jsonb_build_object('active', false);
  end if;

  return jsonb_build_object(
    'active', true,
    'created_at', l.created_at,
    'expires_at', l.expires_at,
    'first_opened_at', l.first_opened_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Driver side: view, start, delivered. Token only.
--
-- None of these raise on a bad link. A refusal comes back as {"ok": false,
-- "reason": ...} so the call commits, which is what lets the per-link attempt
-- counter actually accumulate: an exception would roll the counter back with it.
-- 'invalid' covers every case the driver must not be able to tell apart: an
-- unknown token, a revoked one, an expired one, and an order that has ended.
-- ---------------------------------------------------------------------------

drop function if exists public.driver_link_lookup(text);
drop function if exists public.driver_throttle(text);

create or replace function public.driver_throttle(p_hash text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  n integer;
begin
  insert into public.order_driver_throttle (token_hash, window_start, attempts)
  values (p_hash, now(), 1)
  on conflict (token_hash) do update
    set attempts = case
          when public.order_driver_throttle.window_start < now() - interval '10 minutes' then 1
          else public.order_driver_throttle.attempts + 1
        end,
        window_start = case
          when public.order_driver_throttle.window_start < now() - interval '10 minutes' then now()
          else public.order_driver_throttle.window_start
        end
  returning attempts into n;

  delete from public.order_driver_throttle
   where token_hash <> p_hash
     and window_start < now() - interval '1 hour';

  return n;
end;
$$;

create or replace function public.driver_resolve(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  h text;
  n integer;
  l public.order_driver_links;
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 200 then
    return jsonb_build_object('reason', 'invalid');
  end if;

  h := public.driver_token_hash(p_token);
  n := public.driver_throttle(h);
  if n > 30 then
    return jsonb_build_object('reason', 'throttled');
  end if;

  select * into l
    from public.order_driver_links
   where token_hash = h
     and revoked_at is null
     and closed_at is null
     and expires_at > now();

  if l.id is null then
    return jsonb_build_object('reason', 'invalid');
  end if;

  return jsonb_build_object(
    'reason', 'ok',
    'link_id', l.id,
    'order_id', l.order_id,
    'expires_at', l.expires_at,
    'first_opened_at', l.first_opened_at
  );
end;
$$;

create or replace function public.driver_link_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  r jsonb;
  o public.orders;
  s public.shops;
  items jsonb;
begin
  r := public.driver_resolve(p_token);
  if r->>'reason' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', r->>'reason');
  end if;

  select * into o from public.orders where id = (r->>'order_id')::uuid;
  -- A finished or cancelled order has no driver page any more.
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  if (r->>'first_opened_at') is null then
    update public.order_driver_links set first_opened_at = now() where id = (r->>'link_id')::uuid;
    insert into public.order_driver_events (order_id, link_id, kind) values (o.id, (r->>'link_id')::uuid, 'opened');
  end if;

  select * into s from public.shops where id = o.shop_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'name', i.product_name_snapshot,
           'size', i.size,
           'quantity', i.quantity,
           'unit_price', i.unit_price,
           'subtotal', i.subtotal,
           'notes', i.notes,
           'addons', i.addons
         ) order by i.id), '[]'::jsonb)
    into items
    from public.order_items i
   where i.order_id = o.id;

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'display_code', o.display_code,
      'status', o.status,
      'shop_name', coalesce(s.name_ar, s.name_en, o.shop_id),
      'shop_logo', s.logo_url,
      'shop_phone', s.phone,
      'customer_name', o.customer_name,
      'customer_phone', o.customer_phone,
      'customer_address', o.customer_address,
      'delivery_area', o.delivery_area,
      'delivery_fee', o.delivery_fee,
      'total_amount', o.total_amount,
      'payment_method', o.payment_method,
      'location', o.customer_location,
      'requested_for', o.requested_for,
      'expires_at', r->'expires_at',
      'items', items
    )
  );
end;
$$;

-- ready -> on_the_way. A delivery order cannot skip a step: the progression
-- trigger allows exactly one move forward, so 'preparing' is refused here and
-- the page says the order is still being prepared.
create or replace function public.driver_link_start(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  r jsonb;
  o public.orders;
begin
  r := public.driver_resolve(p_token);
  if r->>'reason' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', r->>'reason');
  end if;

  select * into o from public.orders where id = (r->>'order_id')::uuid for update;
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if o.status <> 'ready' then
    return jsonb_build_object('ok', false, 'reason', 'not_ready', 'status', o.status);
  end if;

  update public.orders
     set status = 'on_the_way', updated_at = now()
   where id = o.id and status = 'ready';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_ready', 'status', o.status);
  end if;

  insert into public.order_driver_events (order_id, link_id, kind) values (o.id, (r->>'link_id')::uuid, 'started');

  return jsonb_build_object('ok', true, 'status', 'on_the_way');
end;
$$;

-- on_the_way -> delivered. Single shot: a second call finds the order no longer
-- on the way and is refused. The link closes on delivery.
create or replace function public.driver_link_delivered(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  r jsonb;
  o public.orders;
begin
  r := public.driver_resolve(p_token);
  if r->>'reason' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', r->>'reason');
  end if;

  select * into o from public.orders where id = (r->>'order_id')::uuid for update;
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if o.status <> 'on_the_way' then
    return jsonb_build_object('ok', false, 'reason', 'not_on_the_way', 'status', o.status);
  end if;

  update public.orders
     set status = 'delivered', delivered_at = now(), updated_at = now()
   where id = o.id and status = 'on_the_way';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_on_the_way', 'status', o.status);
  end if;

  insert into public.order_driver_events (order_id, link_id, kind) values (o.id, (r->>'link_id')::uuid, 'delivered');
  update public.order_driver_links set closed_at = now(), expires_at = least(expires_at, now()) where id = (r->>'link_id')::uuid;

  return jsonb_build_object('ok', true, 'status', 'delivered', 'delivered_at', now());
end;
$$;

revoke all on function public.driver_resolve(text) from public, anon, authenticated;
revoke all on function public.driver_throttle(text) from public, anon, authenticated;
revoke all on function public.driver_link_view(text) from public;
revoke all on function public.driver_link_start(text) from public;
revoke all on function public.driver_link_delivered(text) from public;
grant execute on function public.driver_link_view(text) to anon, authenticated;
grant execute on function public.driver_link_start(text) to anon, authenticated;
grant execute on function public.driver_link_delivered(text) to anon, authenticated;

-- An order that ends has no driver page any more, whichever side ended it:
-- the driver delivering, the owner cancelling, or the owner closing the ticket.
create or replace function public.close_driver_links_on_final()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if new.status in ('delivered', 'completed', 'cancelled')
     and (old.status is distinct from new.status) then
    update public.order_driver_links
       set closed_at = now()
     where order_id = new.id and revoked_at is null and closed_at is null;
  end if;
  return new;
end;
$$;

revoke all on function public.close_driver_links_on_final() from public, anon, authenticated;

drop trigger if exists trg_close_driver_links_on_final on public.orders;
create trigger trg_close_driver_links_on_final
  after update of status on public.orders
  for each row execute function public.close_driver_links_on_final();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.create_driver_link(uuid)     from public;
revoke all on function public.revoke_driver_link(uuid)     from public;
revoke all on function public.driver_link_state(uuid)      from public;

grant execute on function public.create_driver_link(uuid)    to authenticated;
grant execute on function public.revoke_driver_link(uuid)    to authenticated;
grant execute on function public.driver_link_state(uuid)     to authenticated;

-- Supabase grants new functions to anon by default, which "revoke from public"
-- does not undo. Close it: owner functions are for signed-in users only, and the
-- internal helpers are for no one but the functions above.
revoke execute on function public.create_driver_link(uuid)  from anon;
revoke execute on function public.revoke_driver_link(uuid)  from anon;
revoke execute on function public.driver_link_state(uuid)   from anon;
revoke execute on function public.driver_token_hash(text)   from anon, authenticated;
revoke execute on function public.driver_resolve(text)      from anon, authenticated;
