-- 20261208190000_push_dead_endpoints.sql
--
-- A push endpoint can die at the push service while the browser still believes it is
-- subscribed: the site's data is cleared, the token expires, Chrome hands the phone a
-- new one. The sender used to DELETE the row when the push service answered 404/410,
-- which hid the death from the only device that could fix it: on its next load the
-- console found no row for its endpoint and saved the same dead endpoint again, so the
-- next order rang nowhere and nothing said why. That is the 19:16 order (CD-888E4):
-- the route answered {"sent":0,"pruned":1}, and the phone never drew a banner.
--
-- The row is kept and marked instead. The sender reads only live rows, and the console
-- rotates its subscription when it sees the mark on its own endpoint.

alter table public.push_subscriptions add column if not exists dead_at timestamptz;

comment on column public.push_subscriptions.dead_at is
  'When the push service refused this endpoint (404/410). Kept so the device can rotate its subscription instead of re-registering the same dead one.';

create or replace function public.push_prune_endpoint(p_secret text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if not public.push_secret_ok(p_secret) then return; end if;
  update public.push_subscriptions
     set dead_at = now()
   where endpoint = p_endpoint
     and dead_at is null;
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
   where s.shop_id = p_shop_id
     and s.dead_at is null;
  return v_out;
end;
$function$;
