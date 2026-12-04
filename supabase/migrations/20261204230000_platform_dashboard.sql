-- 20261204230000_platform_dashboard.sql
--
-- Backs the platform-owner dashboard: one RPC that returns every shop with the numbers
-- the card shows, a read policy so a platform admin can read every shop's orders, and
-- Realtime on orders so the page updates live.
--
-- Everything here is additive:
--   * the policy is permissive and ORs with the existing order policies, so it cannot
--     narrow what an owner or a barista already sees;
--   * the RPC is security definer and refuses anyone who is not in platform_admins;
--   * adding the table to the publication changes nothing for readers.
--
-- Safe to apply on its own: no table or column changes, no data change, no function
-- that the customer or barista paths call. Idempotent except for the publication line,
-- which raises if the table is already a member.

-- A. a platform admin may read every order (realtime enforces RLS per subscriber)
do $$
begin
  if not exists (
    select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
    where c.relname = 'orders' and p.polname = 'orders_platform_admin_read'
  ) then
    create policy orders_platform_admin_read on public.orders
      for select to authenticated
      using (public.am_i_platform_admin());
  end if;
end $$;

-- B. realtime on new and updated orders
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

-- C. one round trip per dashboard load
create or replace function public.platform_overview()
returns table (
  shop_id text,
  name_ar text,
  name_en text,
  owner_emails text,
  staff_count int,
  catalog_count int,
  orders_today int,
  revenue_today numeric,
  last_order_at timestamptz
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select
      s.id,
      s.name_ar,
      coalesce(nullif(s.name_en, ''), s.name_ar),
      (select string_agg(u.email, ', ' order by u.email)
         from public.shop_members m join auth.users u on u.id = m.user_id
        where m.shop_id = s.id and m.role = 'owner'),
      (select count(*)::int from public.shop_members m where m.shop_id = s.id),
      (select count(*)::int from public.menu_catalog c where c.shop_id = s.id),
      (select count(*)::int from public.orders o
        where o.shop_id = s.id
          and o.created_at >= date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'),
      (select coalesce(sum(o.total_amount), 0) from public.orders o
        where o.shop_id = s.id
          and o.created_at >= date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'),
      (select max(o.created_at) from public.orders o where o.shop_id = s.id)
    from public.shops s
    order by s.id;
end;
$function$;

revoke all on function public.platform_overview() from public, anon;
grant execute on function public.platform_overview() to authenticated, service_role;
