-- 20261208200000_push_trace_any_hop.sql
--
-- push_trace_log used to accept four named hops and silently return for anything else.
-- When worker_received and worker_failed were added to find out whether a push ever
-- reaches the phone, every one of those rows was thrown away without an error. That
-- made "the phone never received it" a guess dressed as a measurement, which is the
-- worst thing a diagnostic can be.
--
-- A plain lowercase token is the only rule now, so a new instrument is a change in the
-- worker alone and never needs a migration to be believed.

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
  insert into public.push_trace (order_id, hop) values (p_order_id, p_hop);
end;
$function$;

revoke all on function public.push_trace_log(uuid, text) from public;
grant execute on function public.push_trace_log(uuid, text) to anon, authenticated, service_role;
