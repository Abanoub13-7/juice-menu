-- Rollback for 20261204290000_shop_theme.sql
-- Removes the theme values, the bucket and its policies, and puts get_shop_by_slug back
-- to the 13 columns it had before. Any uploaded logo or cover file is deleted with the
-- bucket, so run this only when the theme is meant to be gone.

begin;

drop function if exists public.platform_shop_theme_state();
drop function if exists public.platform_set_shop_theme(text, text, text, text);

drop policy if exists shop_assets_admin_delete on storage.objects;
drop policy if exists shop_assets_admin_update on storage.objects;
drop policy if exists shop_assets_admin_insert on storage.objects;
drop policy if exists shop_assets_public_read on storage.objects;

delete from storage.objects where bucket_id = 'shop-assets';
delete from storage.buckets where id = 'shop-assets';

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
  currency_label text
)
language sql
security definer
set search_path to ''
as $function$
  select s.id, s.name_ar, s.name_en, s.description,
         s.phone, s.whatsapp, s.address, s.map_url,
         s.latitude, s.longitude,
         s.timezone, s.currency, s.currency_label
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

revoke all on function public.get_shop_by_slug(text) from public;
grant execute on function public.get_shop_by_slug(text) to anon, authenticated, service_role;

alter table public.shops drop constraint if exists shops_brand_color_format;
alter table public.shops drop constraint if exists shops_logo_url_length;
alter table public.shops drop constraint if exists shops_cover_url_length;

alter table public.shops drop column if exists brand_color;
alter table public.shops drop column if exists logo_url;
alter table public.shops drop column if exists cover_url;

commit;
