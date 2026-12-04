-- 20261204220000_create_order_authenticated_grant.sql
--
-- Fixes a production defect found by the full UI test on 2026-12-04.
--
-- public.create_order(jsonb, text) had no EXECUTE grant for the `authenticated` role:
--
--   create_order(jsonb,text) = postgres=X/postgres | anon=X/postgres | service_role=X/postgres
--
-- Every other customer-facing RPC (get_order_by_token, get_menu_catalog_v2,
-- get_menu_categories, get_menu_addons, get_shop_by_slug) does include authenticated,
-- so this one function had drifted.
--
-- Consequence: any browser holding a Supabase session — a shop owner, a barista, or a
-- customer who signed in to track an order — got a 403 from PostgREST when placing an
-- order, and the customer page showed "تعذر إرسال الطلب، برجاء المحاولة مرة أخرى".
-- The response body was:
--
--   {"code":"42501","message":"permission denied for function create_order"}
--
-- Signed-out customers were unaffected, which is why the defect only appeared in real use
-- on a phone that had signed in before.
--
-- create_order is security definer and validates the shop, the products and the prices
-- itself, so granting EXECUTE adds no capability beyond placing an order for a valid shop.
--
-- Safe to apply on its own: grants only, no data change, no function body change.
-- Idempotent, so re-running it is harmless.

revoke all on function public.create_order(jsonb, text) from public, anon;
grant execute on function public.create_order(jsonb, text) to anon, authenticated, service_role;
