-- Removes everything the leak test created (LOCAL database only). Order matters.
delete from public.order_items where order_id in (select id from public.orders where shop_id = 'testshop');
delete from public.orders where shop_id = 'testshop';
delete from public.menu_catalog where shop_id = 'testshop';
delete from public.menu_addons where shop_id = 'testshop';
delete from public.menu_categories where shop_id = 'testshop';
delete from public.shop_members where shop_id = 'testshop';
delete from public.shops where id = 'testshop';
drop function if exists public._t_run(uuid, boolean, text);
drop function if exists public._t_expect_fail(text, uuid, boolean, text, text);
drop function if exists public._t_expect_ok(text, uuid, boolean, text);
drop table if exists public._t_res;
