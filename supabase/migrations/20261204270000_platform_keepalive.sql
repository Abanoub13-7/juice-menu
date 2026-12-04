-- 20261204270000_platform_keepalive.sql
--
-- A daily keep-alive for a Free plan project: Supabase pauses a Free project after a week
-- without activity, so once a day we make one real request to the project's own API - the
-- same read the public menu page makes for every visitor - plus a read inside the database.
--
-- It writes nothing, changes no setting, adds no table, and is invisible to shops and
-- customers. The key it carries is the public anon key that already ships in the site's
-- JavaScript; it is not a secret and it grants nothing beyond what a visitor already has.

create extension if not exists pg_net;

create or replace function public.platform_keepalive()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'net'
as $function$
declare
  v_key constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJrenBtaXNsbGxuanV4bGd0Ym9kIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyMjY1ODcsImV4cCI6MjEwNDgwMjU4N30.QCfN1nWlCQErHTD-88U9yrqTDQ9awoYnvq8HqZSg9Hg';
  v_slug text;
  v_name text;
  v_request bigint;
begin
  -- a real read inside the database
  select s.id, s.name_ar into v_slug, v_name from public.shops s order by s.id limit 1;

  if v_slug is null then
    return jsonb_build_object('skipped', 'no shops');
  end if;

  -- and a real request to the project's API, which is what the pause check looks at
  select net.http_post(
    url := 'https://bkzpmislllnjuxlgtbod.supabase.co/rest/v1/rpc/get_shop_by_slug',
    body := jsonb_build_object('p_slug', v_slug),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 5000
  ) into v_request;

  return jsonb_build_object('request_id', v_request, 'shop', v_slug, 'shop_name', v_name);
end;
$function$;

revoke all on function public.platform_keepalive() from public, anon, authenticated;
grant execute on function public.platform_keepalive() to service_role;

do $block$
begin
  if exists (select 1 from cron.job where jobname = 'platform-keepalive-daily') then
    perform cron.unschedule('platform-keepalive-daily');
  end if;
end;
$block$;

select cron.schedule(
  'platform-keepalive-daily',
  '23 4 * * *',
  $job$select public.platform_keepalive()$job$
);
