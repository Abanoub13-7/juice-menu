-- Rollback of 20261204210000_staff_management.sql
-- Drops the eight functions and the platform_admins table.
-- No existing shop, member, order or menu row is touched (the table only ever
-- held the seed row, which goes with it).
begin;

drop function if exists public.shop_create(text, text, text, text, text, text, text);
drop function if exists public.staff_remove(text, uuid);
drop function if exists public.staff_set_role(text, uuid, text);
drop function if exists public.staff_add(text, text, text);
drop function if exists public.staff_list(text);
drop function if exists public.my_shops();
drop function if exists public.am_i_platform_admin();
drop function if exists public.assert_platform_admin();

drop table if exists public.platform_admins;

commit;
