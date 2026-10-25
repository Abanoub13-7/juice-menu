import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = path.join(root, 'src', 'data', 'menu.ts')
const outputPath = path.join(root, 'supabase', 'history', '20260913_live_catalog_management.generated.sql')
let source = fs.readFileSync(sourcePath, 'utf8')

source = source
  .replace(/^import[^\n]+\n/gm, '')
  .replace(/export interface SearchableProduct \{[\s\S]*?\n\}/, '')
  .replace(/export /g, '')
  .replace(/: number/g, '')
  .replace(/: string/g, '')
  .replace(/: SizeOption\[\]/g, '')
  .replace(/: Product\[\]/g, '')
  .replace(/: Category\[\]/g, '')
  .replace(/: Product/g, '')
  .replace(/: SearchableProduct\[\]/g, '')
  .replace(/opts\?\s*:\s*\{ ingredients\?; needsReview\?\s*:\s*boolean \}/g, 'opts')

const products = new Function(`${source}\nreturn getAllProducts();`)()
const rows = products.flatMap(({ product, categoryId, categoryName, subcategoryId, subcategoryName }, productIndex) => product.sizes.map((size, sizeIndex) => ({
  productId: product.id,
  productName: product.name,
  size: size.label,
  price: size.price,
  ingredients: product.ingredients ?? null,
  categoryId,
  categoryName,
  subcategoryId: subcategoryId ?? null,
  subcategoryName: subcategoryName ?? null,
  productSortOrder: productIndex + 1,
  sizeSortOrder: sizeIndex + 1,
})))

const quote = (value) => value === null || value === undefined ? 'null' : `'${String(value).replaceAll("'", "''")}'`
const values = rows.map((row) => `  (${quote(row.productId)}, ${quote(row.productName)}, ${quote(row.size)}, ${row.price}, ${quote(row.ingredients)}, ${quote(row.categoryId)}, ${quote(row.categoryName)}, ${quote(row.subcategoryId)}, ${quote(row.subcategoryName)}, ${row.productSortOrder}, ${row.sizeSortOrder})`).join(',\n')

const sql = `-- Generated from src/data/menu.ts by scripts/generate-live-catalog-migration.mjs.
-- This migration performs no DELETE and never changes existing product IDs or prices.

begin;

alter table public.menu_catalog
  add column if not exists ingredients text,
  add column if not exists category_id text,
  add column if not exists category_name text,
  add column if not exists subcategory_id text,
  add column if not exists subcategory_name text,
  add column if not exists product_sort_order integer,
  add column if not exists size_sort_order integer,
  add column if not exists is_active boolean not null default true,
  add column if not exists product_is_active boolean not null default true;

revoke all on table public.menu_catalog from public, anon, authenticated;
alter table public.menu_catalog enable row level security;

create temporary table _menu_catalog_source (
  product_id text not null,
  product_name text not null,
  size text not null,
  unit_price numeric(10, 2) not null,
  ingredients text,
  category_id text not null,
  category_name text not null,
  subcategory_id text,
  subcategory_name text,
  product_sort_order integer not null,
  size_sort_order integer not null,
  primary key (product_id, size)
) on commit drop;

insert into _menu_catalog_source (
  product_id, product_name, size, unit_price, ingredients,
  category_id, category_name, subcategory_id, subcategory_name,
  product_sort_order, size_sort_order
) values
${values};

do $$
declare
  actual_rows integer;
  actual_products integer;
  expected_rows integer;
  expected_products integer;
begin
  select count(*), count(distinct product_id) into actual_rows, actual_products from public.menu_catalog;
  select count(*), count(distinct product_id) into expected_rows, expected_products from _menu_catalog_source;
  if actual_rows <> expected_rows or actual_products <> expected_products then
    raise exception 'Catalog baseline mismatch: actual % rows/% products, expected % rows/% products', actual_rows, actual_products, expected_rows, expected_products;
  end if;
  if exists (
    select 1 from _menu_catalog_source s
    full join public.menu_catalog c using (product_id, size)
    where c.product_id is null or s.product_id is null
  ) then
    raise exception 'Catalog IDs or sizes do not match src/data/menu.ts';
  end if;
  if exists (
    select 1 from _menu_catalog_source s
    join public.menu_catalog c using (product_id, size)
    where c.unit_price is distinct from s.unit_price
  ) then
    raise exception 'Catalog prices differ from src/data/menu.ts; no prices were changed';
  end if;
end;
$$;

update public.menu_catalog c
set product_name = s.product_name,
    ingredients = s.ingredients,
    category_id = s.category_id,
    category_name = s.category_name,
    subcategory_id = s.subcategory_id,
    subcategory_name = s.subcategory_name,
    product_sort_order = s.product_sort_order,
    size_sort_order = s.size_sort_order
from _menu_catalog_source s
where c.product_id = s.product_id and c.size = s.size;

alter table public.menu_catalog
  alter column category_id set not null,
  alter column category_name set not null,
  alter column product_sort_order set not null,
  alter column size_sort_order set not null;

create index if not exists idx_menu_catalog_active_order
  on public.menu_catalog (product_sort_order, size_sort_order)
  where is_active and product_is_active;

create or replace function public.assert_admin()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then raise exception 'Admin role required'; end if;
end;
$$;
revoke all on function public.assert_admin() from public, anon, authenticated;

-- Return type changes require DROP + CREATE. Grants are restored immediately.
drop function if exists public.get_menu_catalog();
create function public.get_menu_catalog()
returns table (
  product_id text, product_name text, size text, unit_price numeric(10, 2),
  ingredients text, category_id text, category_name text,
  subcategory_id text, subcategory_name text,
  product_sort_order integer, size_sort_order integer,
  is_active boolean, product_is_active boolean
)
language sql
security definer
set search_path = pg_catalog, public, extensions
as $$
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  where c.is_active and c.product_is_active
  order by c.product_sort_order, c.size_sort_order;
$$;
revoke all on function public.get_menu_catalog() from public, anon, authenticated;
grant execute on function public.get_menu_catalog() to anon, authenticated;

create or replace function public.get_menu_catalog_admin()
returns table (
  product_id text, product_name text, size text, unit_price numeric(10, 2),
  ingredients text, category_id text, category_name text,
  subcategory_id text, subcategory_name text,
  product_sort_order integer, size_sort_order integer,
  is_active boolean, product_is_active boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
begin
  perform public.assert_admin();
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  order by c.product_sort_order, c.size_sort_order;
end;
$$;
revoke all on function public.get_menu_catalog_admin() from public, anon, authenticated;
grant execute on function public.get_menu_catalog_admin() to authenticated;

create or replace function public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric)
returns public.menu_catalog
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare updated_row public.menu_catalog;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  update public.menu_catalog set unit_price = p_unit_price where product_id = trim(p_product_id) and size = trim(p_size) returning * into updated_row;
  if not found then raise exception 'Product or size not found'; end if;
  return updated_row;
end;
$$;
revoke all on function public.update_catalog_price(text, text, numeric) from public, anon, authenticated;
grant execute on function public.update_catalog_price(text, text, numeric) to authenticated;

create or replace function public.admin_set_product_active(p_product_id text, p_is_active boolean)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare changed integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  update public.menu_catalog set product_is_active = p_is_active where product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke all on function public.admin_set_product_active(text, boolean) from public, anon, authenticated;
grant execute on function public.admin_set_product_active(text, boolean) to authenticated;

create or replace function public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean)
returns public.menu_catalog
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare changed public.menu_catalog;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  update public.menu_catalog set is_active = p_is_active where product_id = trim(p_product_id) and size = trim(p_size) returning * into changed;
  if not found then raise exception 'Product or size not found'; end if;
  return changed;
end;
$$;
revoke all on function public.admin_set_size_active(text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_set_size_active(text, text, boolean) to authenticated;

create or replace function public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric)
returns public.menu_catalog
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare added public.menu_catalog; next_order integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  if nullif(trim(p_size), '') is null then raise exception 'Size is required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  if exists (select 1 from public.menu_catalog where product_id = trim(p_product_id) and size = trim(p_size)) then raise exception 'Duplicate product and size'; end if;
  select coalesce(max(size_sort_order), 0) + 1 into next_order from public.menu_catalog where product_id = trim(p_product_id);
  insert into public.menu_catalog (product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
  select product_id, product_name, trim(p_size), p_unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, next_order, true, product_is_active from public.menu_catalog where product_id = trim(p_product_id) limit 1 returning * into added;
  return added;
end;
$$;
revoke all on function public.admin_add_size(text, text, numeric) from public, anon, authenticated;
grant execute on function public.admin_add_size(text, text, numeric) to authenticated;

create or replace function public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text default null, p_subcategory_id text default null, p_subcategory_name text default null)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare changed integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product name and category are required'; end if;
  update public.menu_catalog set product_name = trim(p_product_name), category_id = trim(p_category_id), category_name = trim(p_category_name), ingredients = nullif(trim(coalesce(p_ingredients, '')), ''), subcategory_id = nullif(trim(coalesce(p_subcategory_id, '')), ''), subcategory_name = nullif(trim(coalesce(p_subcategory_name, '')), '') where product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  if changed = 0 then raise exception 'Product not found'; end if;
  return changed;
end;
$$;
revoke all on function public.admin_update_product(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_product(text, text, text, text, text, text, text) to authenticated;

create or replace function public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text default null, p_subcategory_id text default null, p_subcategory_name text default null)
returns setof public.menu_catalog
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare item jsonb; item_size text; item_price numeric; item_order integer := 0; product_order integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product ID, name, and category are required'; end if;
  if exists (select 1 from public.menu_catalog where product_id = trim(p_product_id)) then raise exception 'Product ID already exists'; end if;
  if p_sizes is null or jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) = 0 then raise exception 'At least one size is required'; end if;
    if jsonb_typeof(p_sizes) <> 'array' then raise exception 'Malformed sizes JSON'; end if;
  select coalesce(max(product_sort_order), 0) + 1 into product_order from public.menu_catalog;
  for item in select value from jsonb_array_elements(p_sizes) loop
    item_order := item_order + 1;
    if jsonb_typeof(item) <> 'object' or nullif(trim(item->>'size'), '') is null then raise exception 'Invalid size'; end if;
    if item->>'price' is null or item->>'price' !~ '^[0-9]+(\\.[0-9]{1,2})?$' then raise exception 'Invalid price'; end if;
    item_size := trim(item->>'size'); item_price := (item->>'price')::numeric;
    if item_price <= 0 or item_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
    if (select count(*) from jsonb_array_elements(p_sizes) other where trim(other->>'size') = item_size) > 1 then raise exception 'Duplicate product and size'; end if;
    insert into public.menu_catalog (product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
    values (trim(p_product_id), trim(p_product_name), item_size, item_price, nullif(trim(coalesce(p_ingredients, '')), ''), trim(p_category_id), trim(p_category_name), nullif(trim(coalesce(p_subcategory_id, '')), ''), nullif(trim(coalesce(p_subcategory_name, '')), ''), product_order, item_order, true, true);
  end loop;
  return query select * from public.menu_catalog where product_id = trim(p_product_id) order by size_sort_order;
end;
$$;
revoke all on function public.admin_create_product(text, text, text, text, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_product(text, text, text, text, jsonb, text, text, text) to authenticated;

create or replace function public.create_order(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare item jsonb; catalog_row record; new_order public.orders; item_quantity integer; item_size text; item_product_id text; item_total numeric(10, 2) := 0; item_count integer := 0; generated_code text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Order must contain at least one item'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    item_count := item_count + 1; if item_count > 100 then raise exception 'Too many order items'; end if;
    item_product_id := item->>'product_id'; item_size := item->>'size';
    if item_product_id is null or item_size is null or jsonb_typeof(item->'quantity') is distinct from 'number' then raise exception 'Invalid order item'; end if;
    if (item->>'quantity')::numeric <> trunc((item->>'quantity')::numeric) then raise exception 'Quantity must be an integer'; end if;
    item_quantity := (item->>'quantity')::integer; if item_quantity < 1 or item_quantity > 50 then raise exception 'Invalid quantity'; end if;
    select product_id, product_name, size, unit_price into catalog_row from public.menu_catalog where product_id = item_product_id and size = item_size and is_active and product_is_active;
    if not found then raise exception 'Invalid or inactive product or size'; end if;
    item_total := item_total + catalog_row.unit_price * item_quantity;
  end loop;
  loop
    generated_code := 'CD-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    begin insert into public.orders (display_code, status, total_amount) values (generated_code, 'new', item_total) returning * into new_order; exit; exception when unique_violation then end;
  end loop;
  for item in select value from jsonb_array_elements(p_items) loop
    item_product_id := item->>'product_id'; item_size := item->>'size'; item_quantity := (item->>'quantity')::integer;
    select product_id, product_name, size, unit_price into catalog_row from public.menu_catalog where product_id = item_product_id and size = item_size and is_active and product_is_active;
    insert into public.order_items (order_id, product_id, product_name_snapshot, size, quantity, unit_price, subtotal) values (new_order.id, catalog_row.product_id, catalog_row.product_name, catalog_row.size, item_quantity, catalog_row.unit_price, catalog_row.unit_price * item_quantity);
  end loop;
  return jsonb_build_object('id', new_order.id, 'public_token', new_order.public_token, 'display_code', new_order.display_code, 'total_amount', new_order.total_amount, 'created_at', new_order.created_at);
end;
$$;
revoke all on function public.create_order(jsonb) from public, anon, authenticated;
grant execute on function public.create_order(jsonb) to anon;

commit;
`

fs.writeFileSync(outputPath, sql)
console.log(`Generated ${rows.length} rows for ${products.length} products at ${path.relative(root, outputPath)}`)
