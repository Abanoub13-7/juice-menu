-- English beside the Arabic on the menu.
--
-- Additive only. Every new column is nullable, the size table starts with fixed labels,
-- and each RPC keeps its name, its arguments and its grants; only columns are added at the
-- end of its result. Nothing is dropped except the function signatures being replaced,
-- which are recreated in the same transaction.
--
-- Written for the owner's choice: a machine draft lands when he saves, he corrects any
-- line in the panel, an unreviewed line stays marked, and a missing English value falls
-- back to the Arabic at render time.

begin;

-- ---------------------------------------------------------------------------
-- 1. English columns beside the Arabic ones
-- ---------------------------------------------------------------------------

alter table public.menu_catalog
  add column if not exists product_name_en      text,
  add column if not exists ingredients_en       text,
  add column if not exists category_name_en     text,
  add column if not exists subcategory_name_en  text,
  add column if not exists en_reviewed          boolean not null default false;

alter table public.menu_categories
  add column if not exists name_en     text,
  add column if not exists en_reviewed boolean not null default false;

alter table public.menu_addons
  add column if not exists name_en     text,
  add column if not exists en_reviewed boolean not null default false;

-- ---------------------------------------------------------------------------
-- 2. Sizes are a short fixed list, so they are translated once here rather than
--    on all 609 catalog rows (J, L, XL, لتر, 2 لتر, ...).
-- ---------------------------------------------------------------------------

create table if not exists public.menu_size_labels (
  label_ar   text primary key,
  label_en   text not null,
  updated_at timestamptz not null default now()
);

insert into public.menu_size_labels (label_ar, label_en) values
  ('J',         'J'),
  ('XL',        'XL'),
  ('L',         'L'),
  ('ص',         'S'),
  ('ك',         'L'),
  ('لتر',       '1 L'),
  ('لتر ونصف',  '1.5 L'),
  ('2 لتر',     '2 L'),
  ('4 لتر',     '4 L'),
  ('السعر',     'Price')
on conflict (label_ar) do nothing;

alter table public.menu_size_labels enable row level security;

drop policy if exists "menu_size_labels_read" on public.menu_size_labels;
create policy "menu_size_labels_read" on public.menu_size_labels
  for select using (true);

grant select on public.menu_size_labels to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Visitor reads: same arguments, English columns appended
-- ---------------------------------------------------------------------------

drop function if exists public.get_menu_catalog_v2(text);
create function public.get_menu_catalog_v2(p_shop_id text default 'alharam')
returns table(
  product_id text, product_name text, size text, unit_price numeric, ingredients text,
  category_id text, category_name text, subcategory_id text, subcategory_name text,
  product_sort_order integer, size_sort_order integer, is_active boolean,
  product_is_active boolean, seasonal_price boolean,
  product_name_en text, ingredients_en text, category_name_en text,
  subcategory_name_en text, en_reviewed boolean
)
language sql
security definer
set search_path to ''
as $function$
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price,
         c.product_name_en, c.ingredients_en, c.category_name_en,
         c.subcategory_name_en, c.en_reviewed
  from public.menu_catalog as c
  where c.shop_id = p_shop_id
    and c.is_active and c.product_is_active
  order by c.product_sort_order, c.size_sort_order;
$function$;

grant execute on function public.get_menu_catalog_v2(text) to anon, authenticated, service_role;

drop function if exists public.get_menu_categories(text);
create function public.get_menu_categories(p_shop_id text default 'alharam')
returns table(id text, name text, image_url text, sort_order integer, name_en text, en_reviewed boolean)
language sql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select c.id, c.name, c.image_url, c.sort_order, c.name_en, c.en_reviewed
  from public.menu_categories c
  where c.shop_id = p_shop_id
    and c.is_active
  order by c.sort_order, c.name;
$function$;

grant execute on function public.get_menu_categories(text) to anon, authenticated, service_role;

drop function if exists public.get_menu_addons(text);
create function public.get_menu_addons(p_shop_id text default 'alharam')
returns table(id text, name text, price numeric, sort_order integer, name_en text, en_reviewed boolean)
language sql
security definer
set search_path to ''
as $function$
  select a.id, a.name, a.price, a.sort_order, a.name_en, a.en_reviewed
  from public.menu_addons as a
  where a.shop_id = p_shop_id
    and a.is_active
  order by a.sort_order, a.name;
$function$;

grant execute on function public.get_menu_addons(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Panel reads: the draft and its reviewed flag are visible to the shop's admins
-- ---------------------------------------------------------------------------

drop function if exists public.get_menu_catalog_admin_v2(text);
create function public.get_menu_catalog_admin_v2(p_shop_id text default 'alharam')
returns table(
  product_id text, product_name text, size text, unit_price numeric, ingredients text,
  category_id text, category_name text, subcategory_id text, subcategory_name text,
  product_sort_order integer, size_sort_order integer, is_active boolean,
  product_is_active boolean, seasonal_price boolean,
  product_name_en text, ingredients_en text, category_name_en text,
  subcategory_name_en text, en_reviewed boolean
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price,
         c.product_name_en, c.ingredients_en, c.category_name_en,
         c.subcategory_name_en, c.en_reviewed
  from public.menu_catalog as c
  where c.shop_id = p_shop_id
  order by c.product_sort_order, c.size_sort_order;
end;
$function$;

grant execute on function public.get_menu_catalog_admin_v2(text) to authenticated, service_role;

drop function if exists public.get_menu_categories_admin(text);
create function public.get_menu_categories_admin(p_shop_id text default 'alharam')
returns table(id text, name text, image_url text, sort_order integer, is_active boolean, name_en text, en_reviewed boolean)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.id, c.name, c.image_url, c.sort_order, c.is_active, c.name_en, c.en_reviewed
  from public.menu_categories c
  where c.shop_id = p_shop_id
  order by c.sort_order, c.name;
end;
$function$;

grant execute on function public.get_menu_categories_admin(text) to authenticated, service_role;

drop function if exists public.get_menu_addons_admin(text);
create function public.get_menu_addons_admin(p_shop_id text default 'alharam')
returns table(id text, name text, price numeric, is_active boolean, sort_order integer, name_en text, en_reviewed boolean)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select a.id, a.name, a.price, a.is_active, a.sort_order, a.name_en, a.en_reviewed
  from public.menu_addons as a
  where a.shop_id = p_shop_id
  order by a.sort_order, a.name;
end;
$function$;

grant execute on function public.get_menu_addons_admin(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Writing the English from the panel
--    Separate small functions so the existing save paths are not rewritten:
--    a product's English is one line, not one per size.
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_product_english(
  p_product_id text,
  p_product_name_en text,
  p_ingredients_en text,
  p_en_reviewed boolean,
  p_shop_id text default 'alharam'
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare updated integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_product_id), '') is null then raise exception 'Product is required'; end if;
  if pg_catalog.char_length(coalesce(p_product_name_en, '')) > 120
     or pg_catalog.char_length(coalesce(p_ingredients_en, '')) > 400 then
    raise exception 'Invalid English text';
  end if;
  update public.menu_catalog
     set product_name_en = nullif(pg_catalog.btrim(coalesce(p_product_name_en, '')), ''),
         ingredients_en  = nullif(pg_catalog.btrim(coalesce(p_ingredients_en, '')), ''),
         en_reviewed     = coalesce(p_en_reviewed, false)
   where shop_id = p_shop_id
     and product_id = p_product_id;
  get diagnostics updated = row_count;
  if updated = 0 then raise exception 'Product not found'; end if;
  return updated;
end;
$function$;

create or replace function public.admin_set_category_english(
  p_id text,
  p_name_en text,
  p_en_reviewed boolean,
  p_shop_id text default 'alharam'
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if pg_catalog.char_length(coalesce(p_name_en, '')) > 80 then raise exception 'Invalid English text'; end if;
  update public.menu_categories
     set name_en = nullif(btrim(coalesce(p_name_en, '')), ''),
         en_reviewed = coalesce(p_en_reviewed, false)
   where shop_id = p_shop_id
     and id = p_id;
  if not found then raise exception 'Category not found'; end if;
end;
$function$;

create or replace function public.admin_set_addon_english(
  p_id text,
  p_name_en text,
  p_en_reviewed boolean,
  p_shop_id text default 'alharam'
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if pg_catalog.char_length(coalesce(p_name_en, '')) > 80 then raise exception 'Invalid English text'; end if;
  update public.menu_addons
     set name_en = nullif(pg_catalog.btrim(coalesce(p_name_en, '')), ''),
         en_reviewed = coalesce(p_en_reviewed, false)
   where shop_id = p_shop_id
     and id = p_id;
  if not found then raise exception 'Add-on not found'; end if;
end;
$function$;

grant execute on function public.admin_set_product_english(text, text, text, boolean, text) to authenticated, service_role;
grant execute on function public.admin_set_category_english(text, text, boolean, text) to authenticated, service_role;
grant execute on function public.admin_set_addon_english(text, text, boolean, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Grants, exactly as they were before
--
-- A recreated function comes back with EXECUTE granted to PUBLIC, and this project's
-- default privileges also hand it to anon. Both are taken back so every function ends with
-- the privileges it had before: the three visitor reads keep anon, the three panel reads
-- and the three new write functions are authenticated only. The size table is readable by
-- the public roles and writable by nobody but the platform.
-- ---------------------------------------------------------------------------

revoke execute on function public.get_menu_catalog_v2(text) from public;
revoke execute on function public.get_menu_categories(text) from public;
revoke execute on function public.get_menu_addons(text) from public;
revoke execute on function public.get_menu_catalog_admin_v2(text) from public;
revoke execute on function public.get_menu_categories_admin(text) from public;
revoke execute on function public.get_menu_addons_admin(text) from public;
revoke execute on function public.admin_set_product_english(text, text, text, boolean, text) from public;
revoke execute on function public.admin_set_category_english(text, text, boolean, text) from public;
revoke execute on function public.admin_set_addon_english(text, text, boolean, text) from public;

revoke execute on function public.get_menu_catalog_admin_v2(text) from anon;
revoke execute on function public.get_menu_categories_admin(text) from anon;
revoke execute on function public.get_menu_addons_admin(text) from anon;
revoke execute on function public.admin_set_product_english(text, text, text, boolean, text) from anon;
revoke execute on function public.admin_set_category_english(text, text, boolean, text) from anon;
revoke execute on function public.admin_set_addon_english(text, text, boolean, text) from anon;

revoke all on public.menu_size_labels from anon, authenticated;
grant select on public.menu_size_labels to anon, authenticated;

commit;
