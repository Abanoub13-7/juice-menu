-- Rollback for 20261205140000_platform_shop_details.
begin;
drop function if exists public.platform_update_shop(text, jsonb);
drop function if exists public.platform_shop_details(text);
commit;
