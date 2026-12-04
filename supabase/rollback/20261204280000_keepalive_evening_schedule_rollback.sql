-- Rollback for 20261204280000_keepalive_evening_schedule.sql
-- Puts the keep-alive back on 04:23 UTC.

select cron.schedule(
  'platform-keepalive-daily',
  '23 4 * * *',
  $job$select public.platform_keepalive()$job$
);
