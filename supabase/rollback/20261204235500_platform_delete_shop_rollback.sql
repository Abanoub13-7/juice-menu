-- Rollback for 20261204235500_platform_delete_shop.sql
-- Drops the two functions. Nothing else was created by that migration, and a shop
-- delete cannot run at all once they are gone.

drop function if exists public.platform_delete_shop(text, text);
drop function if exists public.platform_shop_impact(text);
