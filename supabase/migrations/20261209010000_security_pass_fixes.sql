-- Fresh security pass, 2026-12-09. Three tightenings, no behaviour change for the app.

-- 1. push_trace carried table grants for anon and authenticated, left over from the
--    table's creation. Row-level security has no policy there, so nothing was readable,
--    but TRUNCATE ignores row security and an unnecessary grant is still a grant. The
--    worker writes through push_trace_log, which is SECURITY DEFINER, so revoking the
--    table itself costs the app nothing.
revoke all on public.push_trace from anon, authenticated;

-- 2. push_trace_log accepted any lowercase hop for any order in the last day. That is
--    the point of it, but it also let anyone holding an order id write rows without
--    limit. Keep the diagnostics and cap the growth: a bounded sweep of old rows and a
--    per-order ceiling.
create index if not exists push_trace_at_idx on public.push_trace (at);

create or replace function public.push_trace_log(p_order_id uuid, p_hop text)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if p_hop is null or p_hop !~ '^[a-z][a-z0-9_]{2,31}$' then
    return;
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id and o.created_at > now() - interval '24 hours') then
    return;
  end if;

  -- Old rows leave in bounded batches, so the table cannot grow without end.
  delete from public.push_trace
   where ctid in (select ctid from public.push_trace where at < now() - interval '3 days' limit 500);

  -- And one order cannot collect more than its own short story.
  if (select count(*) from public.push_trace where order_id = p_order_id) >= 100 then
    return;
  end if;

  insert into public.push_trace (order_id, hop) values (p_order_id, p_hop);
end;
$function$;

revoke all on function public.push_trace_log(uuid, text) from public;
grant execute on function public.push_trace_log(uuid, text) to anon, authenticated, service_role;

-- 3. Alerts followed the subscription, not the person. A staff member who had left the
--    shop kept receiving its order codes and totals on their phone, because the row was
--    still live and still theirs. Only current staff (and the platform owner) ring now.
create or replace function public.push_subscriptions_for_shop(p_secret text, p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_out jsonb;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into v_out
    from public.push_subscriptions s
   where s.shop_id = p_shop_id
     and s.dead_at is null
     and (
       exists (
         select 1 from public.shop_members m
          where m.shop_id = s.shop_id and m.user_id = s.user_id
       )
       or exists (
         select 1 from public.platform_admins a where a.user_id = s.user_id
       )
     );
  return v_out;
end;
$function$;
