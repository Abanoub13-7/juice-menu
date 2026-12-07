-- Rollback for 20261207120000_archive_delete_gate.sql
-- Puts the old window-based delete back in reach of the app roles and removes the
-- id-list gate. Only use this if the console is pointed back at the old function.
grant execute on function public.delete_completed_orders_older_than(text, integer) to authenticated;
drop function if exists public.delete_completed_orders_by_id(text, uuid[], integer);
