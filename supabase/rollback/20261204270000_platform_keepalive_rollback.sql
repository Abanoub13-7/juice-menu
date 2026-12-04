-- Rollback for 20261204270000_platform_keepalive.sql
-- Removes the daily keep-alive: its cron job and its function. Nothing else is touched.
-- pg_net stays installed: it only records outgoing requests, and dropping it would delete
-- the request log the keep-alive leaves behind.

select cron.unschedule('platform-keepalive-daily')
 where exists (select 1 from cron.job where jobname = 'platform-keepalive-daily');

drop function if exists public.platform_keepalive();
