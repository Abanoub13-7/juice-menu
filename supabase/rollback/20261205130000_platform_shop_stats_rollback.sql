-- Rollback for 20261205130000_platform_shop_stats.
begin;
drop function if exists public.platform_shop_stats(text);
commit;
