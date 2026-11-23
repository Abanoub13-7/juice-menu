-- Generate sequential product IDs in the database and add the two new menu categories.
-- The next available product ID is computed from existing p<number> identifiers.
create or replace function public.admin_get_next_product_id()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next_id bigint;
begin
  perform public.assert_admin();
  select coalesce(max(substring(mc.product_id from '^p([0-9]+)')::bigint), 0) + 1
    into v_next_id
    from public.menu_catalog as mc
   where mc.product_id ~ '^p[0-9]+$';
  return 'p' || v_next_id::text;
end;
$$;

create or replace function public.admin_create_product_auto(
  p_product_name text,
  p_category_id text,
  p_category_name text,
  p_sizes jsonb,
  p_ingredients text default null,
  p_subcategory_id text default null,
  p_subcategory_name text default null
)
returns setof public.menu_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product_id text;
  v_next_id bigint;
begin
  perform public.assert_admin();

  -- Serialize ID allocation so simultaneous admin submissions cannot reuse an ID.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('menu_catalog_product_id_sequence')::bigint
  );

  select coalesce(max(substring(mc.product_id from '^p([0-9]+)')::bigint), 0) + 1
    into v_next_id
    from public.menu_catalog as mc
   where mc.product_id ~ '^p[0-9]+$';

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
        p_subcategory_name
      );
end;
$$;

revoke all on function public.admin_get_next_product_id() from public, anon, authenticated, service_role;
grant execute on function public.admin_get_next_product_id() to authenticated;

revoke all on function public.admin_create_product_auto(text, text, text, jsonb, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_create_product_auto(text, text, text, jsonb, text, text, text) to authenticated;

insert into public.menu_categories (id, name, image_url, sort_order, is_active)
values
  ('feeds', 'الرضعات', '/images/feeds-category.svg', 136, true),
  ('duo', 'دويتو', '/images/duo-category.svg', 137, true)
on conflict (id) do update
set name = excluded.name,
    image_url = excluded.image_url,
    sort_order = excluded.sort_order,
    is_active = excluded.is_active;
