-- Rollback for 20261205100000_menu_bundle_and_address_en.sql
-- Removes the bundle, restores get_shop_by_slug exactly as it was, and drops the English
-- address column (the two draft addresses go with it; nothing else reads them).

begin;

drop function if exists public.get_menu_bundle(text);

drop function if exists public.get_shop_by_slug(text);
create function public.get_shop_by_slug(p_slug text)
returns table(
  id text, name_ar text, name_en text, description text, phone text, whatsapp text,
  address text, map_url text, latitude numeric, longitude numeric, timezone text,
  currency text, currency_label text, brand_color text, logo_url text, cover_url text,
  theme_overrides jsonb
)
language sql
security definer
set search_path to ''
as $function$
  select s.id, s.name_ar, s.name_en, s.description,
         s.phone, s.whatsapp, s.address, s.map_url,
         s.latitude, s.longitude,
         s.timezone, s.currency, s.currency_label,
         s.brand_color, s.logo_url, s.cover_url,
         s.theme_overrides
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

revoke execute on function public.get_shop_by_slug(text) from public;
grant execute on function public.get_shop_by_slug(text) to anon, authenticated, service_role;

alter table public.shops drop column if exists address_en;

commit;
