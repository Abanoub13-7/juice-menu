-- rollback_push_dead_endpoints.sql
-- Puts the sender back on "delete the row" and drops the mark. The column is only
-- read by the console and the sender, so dropping it loses nothing but the marks.

create or replace function public.push_prune_endpoint(p_secret text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if not public.push_secret_ok(p_secret) then return; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$function$;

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
   where s.shop_id = p_shop_id;
  return v_out;
end;
$function$;

alter table public.push_subscriptions drop column if exists dead_at;
