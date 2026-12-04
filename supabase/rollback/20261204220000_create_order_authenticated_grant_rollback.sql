-- Rollback for 20261204220000_create_order_authenticated_grant.sql
-- Restores the ACL production had before the fix: anon and service_role only.
-- Rolling this back re-breaks order placement for any signed-in browser, so only do it
-- if the grant itself turns out to be wrong.

revoke all on function public.create_order(jsonb, text) from public, anon, authenticated;
grant execute on function public.create_order(jsonb, text) to anon, service_role;
