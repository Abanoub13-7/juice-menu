-- One read for the whole visitor menu, plus an English address for each shop.
--
-- Today the menu page makes separate calls for the shop, the catalog, the categories, the
-- add-ons and the size labels. get_menu_bundle(slug) returns all five in one call, so the
-- first screen waits for one round trip instead of five.
--
-- What changes:
--   * shops.address_en: new nullable text column. Empty = the page shows the Arabic address.
--     The two existing shops get a draft English address (only where it is still empty).
--   * get_shop_by_slug: recreated with address_en appended as the last column. Same
--     argument, same filter (is_active), same grants as before.
--   * get_menu_bundle(p_slug): new. Returns one jsonb object with shop, catalog, categories,
--     addons and size_labels, built from exactly the same filters and ordering as the five
--     existing reads. Returns null for a slug that does not exist or is switched off.
--     anon, authenticated and service_role can run it, like the reads it replaces.
--
-- Nothing is dropped except the old get_shop_by_slug signature, recreated in the same
-- transaction. The five existing functions stay in place, so the old page keeps working.
-- Rollback: supabase/rollback/20261205100000_menu_bundle_and_address_en_rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- 1. English address
-- ---------------------------------------------------------------------------

alter table public.shops add column if not exists address_en text;

update public.shops
   set address_en = 'Al Haram Street - Bitco City - Gad Restaurant, No. 32'
 where id = 'alharam' and address_en is null;

update public.shops
   set address_en = 'King Faisal Street - next to Raneen Showroom - opposite Bazooka Restaurant'
 where id = 'faisal' and address_en is null;

-- ---------------------------------------------------------------------------
-- 2. get_shop_by_slug carries it
-- ---------------------------------------------------------------------------

drop function if exists public.get_shop_by_slug(text);
create function public.get_shop_by_slug(p_slug text)
returns table(
  id text, name_ar text, name_en text, description text, phone text, whatsapp text,
  address text, map_url text, latitude numeric, longitude numeric, timezone text,
  currency text, currency_label text, brand_color text, logo_url text, cover_url text,
  theme_overrides jsonb, address_en text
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
         s.theme_overrides, s.address_en
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

-- ---------------------------------------------------------------------------
-- 3. The bundle
-- ---------------------------------------------------------------------------

create function public.get_menu_bundle(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'shop', jsonb_build_object(
      'id', s.id, 'name_ar', s.name_ar, 'name_en', s.name_en, 'description', s.description,
      'phone', s.phone, 'whatsapp', s.whatsapp, 'address', s.address, 'map_url', s.map_url,
      'latitude', s.latitude, 'longitude', s.longitude, 'timezone', s.timezone,
      'currency', s.currency, 'currency_label', s.currency_label,
      'brand_color', s.brand_color, 'logo_url', s.logo_url, 'cover_url', s.cover_url,
      'theme_overrides', s.theme_overrides, 'address_en', s.address_en
    ),
    'catalog', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_id', c.product_id, 'product_name', c.product_name, 'size', c.size,
               'unit_price', c.unit_price, 'ingredients', c.ingredients,
               'category_id', c.category_id, 'category_name', c.category_name,
               'subcategory_id', c.subcategory_id, 'subcategory_name', c.subcategory_name,
               'product_sort_order', c.product_sort_order, 'size_sort_order', c.size_sort_order,
               'is_active', c.is_active, 'product_is_active', c.product_is_active,
               'seasonal_price', c.seasonal_price,
               'product_name_en', c.product_name_en, 'ingredients_en', c.ingredients_en,
               'category_name_en', c.category_name_en, 'subcategory_name_en', c.subcategory_name_en,
               'en_reviewed', c.en_reviewed
             ) order by c.product_sort_order, c.size_sort_order)
        from public.menu_catalog as c
       where c.shop_id = s.id and c.is_active and c.product_is_active
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', k.id, 'name', k.name, 'image_url', k.image_url, 'sort_order', k.sort_order,
               'name_en', k.name_en, 'en_reviewed', k.en_reviewed
             ) order by k.sort_order, k.name)
        from public.menu_categories as k
       where k.shop_id = s.id and k.is_active
    ), '[]'::jsonb),
    'addons', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'name', a.name, 'price', a.price, 'sort_order', a.sort_order,
               'name_en', a.name_en, 'en_reviewed', a.en_reviewed
             ) order by a.sort_order, a.name)
        from public.menu_addons as a
       where a.shop_id = s.id and a.is_active
    ), '[]'::jsonb),
    'size_labels', coalesce((
      select jsonb_agg(jsonb_build_object('label_ar', z.label_ar, 'label_en', z.label_en)
                       order by z.label_ar)
        from public.menu_size_labels as z
    ), '[]'::jsonb)
  )
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Grants: exactly what the reads it replaces have (anon, authenticated, service_role).
--    A recreated function comes back with EXECUTE for PUBLIC, so that is taken back.
-- ---------------------------------------------------------------------------

revoke execute on function public.get_shop_by_slug(text) from public;
revoke execute on function public.get_menu_bundle(text) from public;
grant execute on function public.get_shop_by_slug(text) to anon, authenticated, service_role;
grant execute on function public.get_menu_bundle(text) to anon, authenticated, service_role;

commit;
