alter table public.menu_catalog
  add column if not exists seasonal_price boolean not null default false;

create or replace function public.get_menu_catalog_v2()
returns table (
  product_id text,
  product_name text,
  size text,
  unit_price numeric,
  ingredients text,
  category_id text,
  category_name text,
  subcategory_id text,
  subcategory_name text,
  product_sort_order integer,
  size_sort_order integer,
  is_active boolean,
  product_is_active boolean,
  seasonal_price boolean
)
language sql
security definer
set search_path = ''
as $$
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price
  from public.menu_catalog as c
  where c.is_active and c.product_is_active
  order by c.product_sort_order, c.size_sort_order;
$$;

create or replace function public.get_menu_catalog_admin_v2()
returns table (
  product_id text,
  product_name text,
  size text,
  unit_price numeric,
  ingredients text,
  category_id text,
  category_name text,
  subcategory_id text,
  subcategory_name text,
  product_sort_order integer,
  size_sort_order integer,
  is_active boolean,
  product_is_active boolean,
  seasonal_price boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price
  from public.menu_catalog as c
  order by c.product_sort_order, c.size_sort_order;
end;
$$;

create or replace function public.admin_set_product_seasonal_price(
  p_product_id text,
  p_seasonal_price boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed integer;
begin
  perform public.assert_admin();
  if nullif(pg_catalog.btrim(p_product_id), '') is null then
    raise exception 'Product ID is required';
  end if;

  update public.menu_catalog
     set seasonal_price = coalesce(p_seasonal_price, false)
   where product_id = pg_catalog.btrim(p_product_id);

  get diagnostics v_changed = row_count;
  if v_changed = 0 then
    raise exception 'Product not found';
  end if;
  return v_changed;
end;
$$;

revoke all on function public.get_menu_catalog_v2() from public;
revoke all on function public.get_menu_catalog_admin_v2() from public, anon, authenticated;
revoke all on function public.admin_set_product_seasonal_price(text, boolean) from public, anon, authenticated;
grant execute on function public.get_menu_catalog_v2() to anon, authenticated;
grant execute on function public.get_menu_catalog_admin_v2() to authenticated;
grant execute on function public.admin_set_product_seasonal_price(text, boolean) to authenticated;