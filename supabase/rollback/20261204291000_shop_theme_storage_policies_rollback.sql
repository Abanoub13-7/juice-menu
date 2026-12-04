-- Rollback for 20261204291000_shop_theme_storage_policies.sql
-- Puts back the policy definitions written by 20261204290000_shop_theme.sql.
-- Note: those definitions do not work (they read public.platform_admins, which the browser
-- may not read), so a rollback here restores a known-broken state on purpose.

begin;

drop policy if exists shop_assets_public_read on storage.objects;
create policy shop_assets_public_read on storage.objects
  for select
  using (bucket_id = 'shop-assets');

drop policy if exists shop_assets_admin_insert on storage.objects;
create policy shop_assets_admin_insert on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'shop-assets'
    and exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
  );

drop policy if exists shop_assets_admin_update on storage.objects;
create policy shop_assets_admin_update on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'shop-assets'
    and exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
  )
  with check (
    bucket_id = 'shop-assets'
    and exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
  );

drop policy if exists shop_assets_admin_delete on storage.objects;
create policy shop_assets_admin_delete on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'shop-assets'
    and exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
  );

commit;
