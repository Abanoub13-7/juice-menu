-- =============================================================================
-- check-tenant-scope.sql  (READ ONLY, safe to run any time, changes nothing)
-- Run it in the Supabase SQL Editor after every change to a database function.
--
-- Query 1: functions that touch the shop tables WITHOUT mentioning shop_id.
--   Expected result: only recalc_order_total (a trigger that works on one order's
--   items, already tied to one shop through the order).
-- Query 2: functions that are shop-scoped but have NO shop check at the top.
--   Public read functions (menu, order by token, shop by slug) are expected.
--   Any function with "admin" in its name or a list_*/advance_* name showing up
--   here is a problem.
-- Query 3: tables in public WITHOUT row level security, or readable by the
--   browser roles (anon / authenticated). Expected: no rows.
-- =============================================================================

-- 1) shop tables used without a shop_id condition
select 'Q1 no shop_id' as check_name, p.proname as fn,
       pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.prokind = 'f'
  and p.prosrc ~* '(menu_catalog|menu_addons|menu_categories|orders|order_items)'
  and p.prosrc !~* 'shop_id'
order by 2;

-- 2) staff-style functions with no membership check
select 'Q2 no membership check' as check_name, p.proname as fn,
       pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.prokind = 'f'
  and p.prosecdef
  and p.prosrc ~* '(menu_catalog|menu_addons|menu_categories|orders|order_items)'
  and p.prosrc !~* '(assert_shop_member|shop_members)'
  and p.proname !~ '^(get_menu_catalog|get_menu_catalog_v2|get_menu_categories|get_menu_addons|get_order_by_token|create_order|get_shop_by_slug)$'
order by 2;

-- 3) tables without RLS, or with direct access for browser roles
select 'Q3 table exposure' as check_name, c.relname as tbl,
       c.relrowsecurity as rls_on,
       has_table_privilege('anon', c.oid, 'select') as anon_select,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_select
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and (not c.relrowsecurity
       or has_table_privilege('anon', c.oid, 'select,insert,update,delete')
       or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete'))
order by 2;
