-- 20261204291000_shop_theme_storage_policies.sql
--
-- Fix for the bucket policies in 20261204290000_shop_theme.sql.
--
-- Those policies asked the storage API whether the caller is a platform admin by reading
-- public.platform_admins directly. That table is deliberately unreadable from the browser
-- (RLS on, every grant revoked), so the check itself failed with "permission denied for
-- table platform_admins" and every upload was refused with a 400.
--
-- The four policies are recreated to call public.am_i_platform_admin() instead: the same
-- check, but through the security-definer function that already exists for exactly this
-- question and is granted to authenticated. Nothing else changes.
--
-- Rollback: supabase/rollback/20261204291000_shop_theme_storage_policies_rollback.sql

begin;

drop policy if exists shop_assets_public_read on storage.objects;
create policy shop_assets_public_read on storage.objects
  for select
  using (bucket_id = 'shop-assets');

drop policy if exists shop_assets_admin_insert on storage.objects;
create policy shop_assets_admin_insert on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'shop-assets' and public.am_i_platform_admin());

drop policy if exists shop_assets_admin_update on storage.objects;
create policy shop_assets_admin_update on storage.objects
  for update
  to authenticated
  using (bucket_id = 'shop-assets' and public.am_i_platform_admin())
  with check (bucket_id = 'shop-assets' and public.am_i_platform_admin());

drop policy if exists shop_assets_admin_delete on storage.objects;
create policy shop_assets_admin_delete on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'shop-assets' and public.am_i_platform_admin());

commit;
