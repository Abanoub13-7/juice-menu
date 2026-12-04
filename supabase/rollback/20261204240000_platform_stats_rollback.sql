-- Rollback for 20261204240000_platform_stats.sql
-- Drops the statistics function; the dashboard then shows the shop cards only.

drop function if exists public.platform_stats();
