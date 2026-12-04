-- Rollback for 20261204230000_platform_dashboard.sql
-- Removes the dashboard RPC, the platform-admin read policy on orders, and orders from
-- the realtime publication. Dropping the policy cannot affect owners or baristas, who
-- keep the policies they had before.

drop function if exists public.platform_overview();

drop policy if exists orders_platform_admin_read on public.orders;

do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime drop table public.orders;
  end if;
end $$;
