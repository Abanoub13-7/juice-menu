-- =============================================================================
-- 20261204200000_admin_requires_shop_membership.sql
-- Batch 6. Closes a cross-shop hole found by the leak test.
--
-- Before: the 18 staff functions below only checked that the caller has the
--   global role "admin" in their login token (public.assert_admin()). That token
--   role is not tied to a shop, so an admin of shop A could change prices,
--   products, categories and add-ons of shop B, or delete shop B's completed
--   orders, just by sending B's shop id. Harmless today (one shop, one account),
--   a real hole the day a second shop has its own admin.
-- After: each function requires the caller to be an owner or admin OF THAT SHOP
--   (a row in shop_members for the shop id passed in).
--
-- What stays the same: function names, parameters, return types, grants, and
--   what each function does after the check. The existing account is already
--   the owner of shop alharam (seeded in batch 3), so nothing changes for him.
-- Safe to run twice (create or replace). Changes no data and no permissions.
-- Rollback: supabase/rollback/20261204200000_admin_requires_shop_membership_rollback.sql
-- =============================================================================

begin;

CREATE OR REPLACE FUNCTION public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare added public.menu_catalog; next_order integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  if nullif(trim(p_size), '') is null then raise exception 'Size is required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  if exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id) and size = trim(p_size)) then raise exception 'Duplicate product and size'; end if;
  select coalesce(max(size_sort_order), 0) + 1 into next_order from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id);
  insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
  select shop_id, product_id, product_name, trim(p_size), p_unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, next_order, true, product_is_active
    from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id) limit 1
  returning * into added;
  return added;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS SETOF menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare item jsonb; item_size text; item_price numeric; item_order integer := 0; product_order integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product ID, name, and category are required'; end if;
  if exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id)) then raise exception 'Product ID already exists'; end if;
  if p_sizes is null or jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) = 0 then raise exception 'At least one size is required'; end if;
  select coalesce(max(product_sort_order), 0) + 1 into product_order from public.menu_catalog where shop_id = p_shop_id;
  for item in select value from jsonb_array_elements(p_sizes) loop
    item_order := item_order + 1;
    if jsonb_typeof(item) <> 'object' or nullif(trim(item->>'size'), '') is null then raise exception 'Invalid size'; end if;
    if item->>'price' is null or item->>'price' !~ '^[0-9]+(\.[0-9]{1,2})?$' then raise exception 'Invalid price'; end if;
    item_size := trim(item->>'size'); item_price := (item->>'price')::numeric;
    if item_price <= 0 or item_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
    if (select count(*) from jsonb_array_elements(p_sizes) other where trim(other->>'size') = item_size) > 1 then raise exception 'Duplicate product and size'; end if;
    insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
    values (p_shop_id, trim(p_product_id), trim(p_product_name), item_size, item_price, nullif(trim(coalesce(p_ingredients, '')), ''), trim(p_category_id), trim(p_category_name), nullif(trim(coalesce(p_subcategory_id, '')), ''), nullif(trim(coalesce(p_subcategory_name, '')), ''), product_order, item_order, true, true);
  end loop;
  return query select * from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id) order by size_sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_product_auto(p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS SETOF menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_product_id text;
  v_next_id bigint;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('menu_catalog_product_id_sequence:' || p_shop_id)::bigint
  );
  select coalesce(max(substring(mc.product_id from '^p([0-9]+)')::bigint), 0) + 1
    into v_next_id
    from public.menu_catalog as mc
   where mc.shop_id = p_shop_id
     and mc.product_id ~ '^p[0-9]+$';
  v_product_id := 'p' || v_next_id::text;
  return query
    select *
      from public.admin_create_product(
        v_product_id,
        p_product_name,
        p_category_id,
        p_category_name,
        p_sizes,
        p_ingredients,
        p_subcategory_id,
        p_subcategory_name,
        p_shop_id
      );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_completed_orders(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare removed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  delete from public.orders where shop_id = p_shop_id and status = 'completed';
  get diagnostics removed = row_count;
  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_menu_category(p_id text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if exists (select 1 from public.menu_catalog where shop_id = p_shop_id and category_id = trim(p_id)) then raise exception 'Category has products'; end if;
  delete from public.menu_categories where shop_id = p_shop_id and id = trim(p_id);
  if not found then raise exception 'Category not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_next_product_id(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_next_id bigint;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  select coalesce(max(substring(mc.product_id from '^p([0-9]+)')::bigint), 0) + 1
    into v_next_id
    from public.menu_catalog as mc
   where mc.shop_id = p_shop_id
     and mc.product_id ~ '^p[0-9]+$';
  return 'p' || v_next_id::text;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_move_menu_category(p_id text, p_direction integer, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare a public.menu_categories; b public.menu_categories;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  select * into a from public.menu_categories where shop_id = p_shop_id and id = trim(p_id);
  if not found then raise exception 'Category not found'; end if;
  if p_direction < 0 then
    select * into b from public.menu_categories where shop_id = p_shop_id and sort_order < a.sort_order order by sort_order desc, id desc limit 1;
  else
    select * into b from public.menu_categories where shop_id = p_shop_id and sort_order > a.sort_order order by sort_order, id limit 1;
  end if;
  if found then
    update public.menu_categories set sort_order = -1 where shop_id = p_shop_id and id = a.id;
    update public.menu_categories set sort_order = a.sort_order where shop_id = p_shop_id and id = b.id;
    update public.menu_categories set sort_order = b.sort_order where shop_id = p_shop_id and id = a.id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_active(p_product_id text, p_is_active boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  update public.menu_catalog set product_is_active = p_is_active
   where shop_id = p_shop_id and product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_seasonal_price(p_product_id text, p_seasonal_price boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_changed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_shop_id), '') is null then
    raise exception 'Shop is required';
  end if;
  if nullif(pg_catalog.btrim(p_product_id), '') is null then
    raise exception 'Product ID is required';
  end if;

  update public.menu_catalog
     set seasonal_price = coalesce(p_seasonal_price, false)
   where shop_id = p_shop_id
     and product_id = pg_catalog.btrim(p_product_id);

  get diagnostics v_changed = row_count;
  if v_changed = 0 then
    raise exception 'Product not found';
  end if;
  return v_changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed public.menu_catalog;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  update public.menu_catalog set is_active = p_is_active
   where shop_id = p_shop_id and product_id = trim(p_product_id) and size = trim(p_size)
  returning * into changed;
  if not found then raise exception 'Product or size not found'; end if;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_menu_addon(p_id text, p_name text, p_price numeric, p_is_active boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(pg_catalog.btrim(p_id), '') is null
     or nullif(pg_catalog.btrim(p_name), '') is null
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) > 80 then
    raise exception 'Invalid add-on details';
  end if;
  if p_price is null or p_price::text in ('NaN', 'Infinity', '-Infinity')
     or p_price < 0 or p_price <> pg_catalog.round(p_price, 2)
     or p_price > 999999.99 then
    raise exception 'Invalid add-on price';
  end if;
  update public.menu_addons
     set name = pg_catalog.btrim(p_name),
         price = p_price,
         is_active = coalesce(p_is_active, true),
         updated_at = pg_catalog.now()
   where shop_id = p_shop_id
     and id = p_id;
  if not found then raise exception 'Add-on not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product name and category are required'; end if;
  update public.menu_catalog set product_name = trim(p_product_name), category_id = trim(p_category_id), category_name = trim(p_category_name), ingredients = nullif(trim(coalesce(p_ingredients, '')), ''), subcategory_id = nullif(trim(coalesce(p_subcategory_id, '')), ''), subcategory_name = nullif(trim(coalesce(p_subcategory_name, '')), '')
   where shop_id = p_shop_id and product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  if changed = 0 then raise exception 'Product not found'; end if;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_upsert_menu_category(p_id text, p_name text, p_image_url text DEFAULT NULL::text, p_sort_order integer DEFAULT NULL::integer, p_is_active boolean DEFAULT true, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_categories
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare result public.menu_categories;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_id), '') is null or trim(p_id) !~ '^[a-z0-9-]+$' or nullif(trim(p_name), '') is null then raise exception 'Invalid category'; end if;
  insert into public.menu_categories (shop_id, id, name, image_url, sort_order, is_active)
  values (
    p_shop_id, trim(p_id), trim(p_name), nullif(trim(coalesce(p_image_url, '')), ''),
    coalesce(p_sort_order, (select coalesce(max(sort_order), 0) + 1 from public.menu_categories where shop_id = p_shop_id)),
    p_is_active
  )
  on conflict (shop_id, id) do update
    set name = excluded.name, image_url = excluded.image_url,
        sort_order = excluded.sort_order, is_active = excluded.is_active
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_addons_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(id text, name text, price numeric, is_active boolean, sort_order integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select a.id, a.name, a.price, a.is_active, a.sort_order
  from public.menu_addons as a
  where a.shop_id = p_shop_id
  order by a.sort_order, a.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_catalog_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  where c.shop_id = p_shop_id
  order by c.product_sort_order, c.size_sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_catalog_admin_v2(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean, seasonal_price boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price
  from public.menu_catalog as c
  where c.shop_id = p_shop_id
  order by c.product_sort_order, c.size_sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_categories_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(id text, name text, image_url text, sort_order integer, is_active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.id, c.name, c.image_url, c.sort_order, c.is_active
  from public.menu_categories c
  where c.shop_id = p_shop_id
  order by c.sort_order, c.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare updated_row public.menu_catalog;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  update public.menu_catalog set unit_price = p_unit_price
   where shop_id = p_shop_id and product_id = trim(p_product_id) and size = trim(p_size)
  returning * into updated_row;
  if not found then raise exception 'Product or size not found'; end if;
  return updated_row;
end;
$function$;

commit;
