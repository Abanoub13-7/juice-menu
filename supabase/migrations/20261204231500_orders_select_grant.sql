-- 20261204231500_orders_select_grant.sql
--
-- Realtime needs a real table read to authorise a subscriber: Postgres Changes checks
-- RLS by running the subscription's read as the subscriber's role, so a table with no
-- SELECT grant to `authenticated` delivers nothing, however good the policy is.
--
-- public.orders had no grants at all: every customer and barista path goes through a
-- security-definer RPC (create_order, get_order_by_token, the barista functions). The
-- only policy on the table is orders_platform_admin_read (SELECT, permissive, role
-- authenticated, using am_i_platform_admin()), added by 20261204230000.
--
-- So this grant opens exactly one door: a platform admin reading orders. An owner, a
-- barista or any other signed-in account still reads zero rows, and anon has no grant
-- at all. Verified after applying, with the ACL of each role and real API reads.
--
-- Safe to apply on its own: a grant only, no policy change, no data change.
-- Idempotent.

grant select on public.orders to authenticated;
