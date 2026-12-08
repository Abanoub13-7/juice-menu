-- rollback_push_trace_any_hop.sql
-- Back to the four named hops.

create or replace function public.push_trace_log(p_order_id uuid, p_hop text)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if p_hop not in ('fcm_accepted', 'worker_shown', 'page_shown', 'route_fallback') then
    return;
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id and o.created_at > now() - interval '24 hours') then
    return;
  end if;
  insert into public.push_trace (order_id, hop) values (p_order_id, p_hop);
end;
$function$;
