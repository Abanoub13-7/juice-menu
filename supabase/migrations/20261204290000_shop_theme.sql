-- 20261204290000_shop_theme.sql
--
-- Per-shop look: one brand colour, one logo, one cover image. Additive.
--
-- What it adds:
--   * shops.brand_color, shops.logo_url, shops.cover_url - all nullable, and null means
--     "no theme": the customer menu then renders exactly as it does today;
--   * get_shop_by_slug carries the three new columns (dropped and recreated, the only
--     reader of it is the public menu page);
--   * a public-read storage bucket shop-assets, writable only by a platform admin, so an
--     uploaded logo and cover have somewhere to live;
--   * platform_set_shop_theme() - the platform admin sets or clears the three values;
--   * platform_shop_theme_state() - the dashboard reads every shop's three values.
--
-- No row of existing data is touched, no other table changes, and the customer menu keeps
-- working while the columns are null. Safe to run twice.
-- Rollback: supabase/rollback/20261204290000_shop_theme_rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- A. the three values on the shop. Null everywhere = today's look, which is why
--    there is no backfill and no default colour.
-- ---------------------------------------------------------------------------
alter table public.shops add column if not exists brand_color text;
alter table public.shops add column if not exists logo_url text;
alter table public.shops add column if not exists cover_url text;

alter table public.shops drop constraint if exists shops_brand_color_format;
alter table public.shops add constraint shops_brand_color_format
  check (brand_color is null or brand_color ~ '^#[0-9A-Fa-f]{6}$');

alter table public.shops drop constraint if exists shops_logo_url_length;
alter table public.shops add constraint shops_logo_url_length
  check (logo_url is null or (char_length(logo_url) between 8 and 600 and logo_url like 'https://%'));

alter table public.shops drop constraint if exists shops_cover_url_length;
alter table public.shops add constraint shops_cover_url_length
  check (cover_url is null or (char_length(cover_url) between 8 and 600 and cover_url like 'https://%'));

comment on column public.shops.brand_color is 'Hex colour #RRGGBB of the shop brand. Null = the built-in palette.';
comment on column public.shops.logo_url is 'Public URL of the shop logo (transparent PNG/SVG/WebP). Null = the built-in logo.';
comment on column public.shops.cover_url is 'Public URL of the shop cover image. Null = the built-in hero photo.';

-- ---------------------------------------------------------------------------
-- B. the customer menu reads them. Recreated to carry three more columns.
-- ---------------------------------------------------------------------------
drop function if exists public.get_shop_by_slug(text);
create function public.get_shop_by_slug(p_slug text)
returns table(
  id text,
  name_ar text,
  name_en text,
  description text,
  phone text,
  whatsapp text,
  address text,
  map_url text,
  latitude numeric,
  longitude numeric,
  timezone text,
  currency text,
  currency_label text,
  brand_color text,
  logo_url text,
  cover_url text
)
language sql
security definer
set search_path to ''
as $function$
  select s.id, s.name_ar, s.name_en, s.description,
         s.phone, s.whatsapp, s.address, s.map_url,
         s.latitude, s.longitude,
         s.timezone, s.currency, s.currency_label,
         s.brand_color, s.logo_url, s.cover_url
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

revoke all on function public.get_shop_by_slug(text) from public;
grant execute on function public.get_shop_by_slug(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- C. where an uploaded logo and cover live. One bucket, public to read (the menu
--    page shows them to every visitor), writable by a platform admin only.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'shop-assets',
  'shop-assets',
  true,
  3145728,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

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

-- ---------------------------------------------------------------------------
-- D. the platform admin sets the three values. Sending null clears that value, so
--    the panel always sends the whole state and one call is one save.
-- ---------------------------------------------------------------------------
create or replace function public.platform_set_shop_theme(
  p_shop_id text,
  p_brand_color text default null,
  p_logo_url text default null,
  p_cover_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_color text := nullif(btrim(coalesce(p_brand_color, '')), '');
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');
  v_exists text;
begin
  perform public.assert_platform_admin();

  if v_color is not null and v_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'bad_color' using hint = '#RRGGBB';
  end if;
  if v_logo is not null and v_logo not like 'https://%' then
    raise exception 'bad_logo_url' using hint = 'https only';
  end if;
  if v_cover is not null and v_cover not like 'https://%' then
    raise exception 'bad_cover_url' using hint = 'https only';
  end if;

  select s.id into v_exists from public.shops s where s.id = p_shop_id for update;
  if v_exists is null then
    raise exception 'shop_not_found';
  end if;

  update public.shops
     set brand_color = lower(v_color),
         logo_url = v_logo,
         cover_url = v_cover,
         updated_at = now()
   where id = p_shop_id;

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'brand_color', lower(v_color),
    'logo_url', v_logo,
    'cover_url', v_cover
  );
end;
$function$;

revoke all on function public.platform_set_shop_theme(text, text, text, text) from public, anon;
grant execute on function public.platform_set_shop_theme(text, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- E. the dashboard reads every shop's three values in one call.
-- ---------------------------------------------------------------------------
drop function if exists public.platform_shop_theme_state();
create function public.platform_shop_theme_state()
returns table (shop_id text, brand_color text, logo_url text, cover_url text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id, s.brand_color, s.logo_url, s.cover_url
      from public.shops s
     order by s.id;
end;
$function$;

revoke all on function public.platform_shop_theme_state() from public, anon;
grant execute on function public.platform_shop_theme_state() to authenticated, service_role;

commit;
