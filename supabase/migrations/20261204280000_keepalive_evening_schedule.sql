-- 20261204280000_keepalive_evening_schedule.sql
--
-- Moves the daily keep-alive earlier in the night: 23:10 UTC, which is 01:10 in Cairo in
-- winter and 02:10 in summer. Same job name, same command, only the schedule changes, and
-- cron.schedule replaces the schedule of a job that already carries that name.
--
-- It also keeps the two jobs apart: the subscription suspension runs at 22:05 UTC.

select cron.schedule(
  'platform-keepalive-daily',
  '10 23 * * *',
  $job$select public.platform_keepalive()$job$
);
