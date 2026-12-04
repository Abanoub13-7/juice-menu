-- Rollback for 20261204231500_orders_select_grant.sql
-- Takes the read grant away again. The dashboard's realtime feed stops delivering;
-- nothing else changes, because no other path reads public.orders directly.

revoke select on public.orders from authenticated;
