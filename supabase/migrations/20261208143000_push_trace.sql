-- Where each order's alert spent its time.
--
-- The push leaves our hands at the moment FCM accepts it, and everything after that
-- is the phone: the push service, the radio, Doze, and the worker. Those minutes are
-- invisible from a server log, so the worker stamps its own arrival here and the two
-- timestamps are read side by side.
--
-- Deliberately tiny and self-limiting: only known hop names for an order placed in the
-- last two hours are stored, so nothing can grow this table without bound.

create table if not exists public.push_trace (
  id bigserial primary key,
  order_id uuid not null,
  hop text not null,
  at timestamptz not null default now()
);

create index if not exists push_trace_order_idx on public.push_trace (order_id, at);

alter table public.push_trace enable row level security;

-- The worker has no session: it reaches this through the anon key that already ships
-- in the app, so the function decides what is worth keeping rather than the caller.
create or replace function public.push_trace_log(p_order_id uuid, p_hop text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_hop not in ('fcm_accepted', 'worker_shown', 'page_shown', 'route_fallback') then
    return;
  end if;
  if not exists (
    select 1 from public.orders o
     where o.id = p_order_id
       and o.created_at > now() - interval '24 hours'
  ) then
    return;
  end if;
  insert into public.push_trace (order_id, hop) values (p_order_id, p_hop);
end;
$$;

revoke all on function public.push_trace_log(uuid, text) from public;
grant execute on function public.push_trace_log(uuid, text) to anon, authenticated, service_role;
