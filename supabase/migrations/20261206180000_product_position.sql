-- A new product used to land at the end of the whole catalog: admin_create_product
-- takes the global max sort order, so it never sat where the owner wanted it inside
-- its own category. This adds the one thing missing: put a product at a chosen place
-- among its category's products, and renumber that category so the order holds.
create or replace function public.admin_set_product_position(
  p_product_id text,
  p_position integer default null,
  p_shop_id text default 'alharam'
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product text := trim(p_product_id);
  v_category text;
  v_ids text[];
  v_new text[] := '{}';
  v_pos integer;
  v_i integer;
  v_base integer;
begin
  -- The shop's owner or admin, and a platform admin opening any shop.
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  select category_id into v_category
    from public.menu_catalog
   where shop_id = p_shop_id and product_id = v_product
   limit 1;
  if v_category is null then
    raise exception 'product % is not in shop %', v_product, p_shop_id;
  end if;

  -- The category's products in the order the menu shows them today.
  select array_agg(product_id order by ord, product_id) into v_ids
    from (
      select product_id, min(product_sort_order) as ord
        from public.menu_catalog
       where shop_id = p_shop_id and category_id = v_category
       group by product_id
    ) s;

  v_ids := array_remove(coalesce(v_ids, '{}'), v_product);
  v_pos := coalesce(p_position, coalesce(array_length(v_ids, 1), 0) + 1);
  v_pos := greatest(1, least(v_pos, coalesce(array_length(v_ids, 1), 0) + 1));

  -- Rebuild the list with the product at the wanted place.
  for v_i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    if v_i = v_pos then
      v_new := v_new || v_product;
    end if;
    v_new := v_new || v_ids[v_i];
  end loop;
  if v_pos > coalesce(array_length(v_ids, 1), 0) then
    v_new := v_new || v_product;
  end if;

  -- Renumber the category from where it already starts, in tens, so the order is
  -- exact and a later insert has room between two products.
  select coalesce(min(product_sort_order), 0) - 10 into v_base
    from public.menu_catalog
   where shop_id = p_shop_id and category_id = v_category;

  for v_i in 1 .. coalesce(array_length(v_new, 1), 0) loop
    update public.menu_catalog
       set product_sort_order = v_base + v_i * 10
     where shop_id = p_shop_id
       and category_id = v_category
       and product_id = v_new[v_i];
  end loop;
end;
$$;

revoke all on function public.admin_set_product_position(text, integer, text) from public, anon;
grant execute on function public.admin_set_product_position(text, integer, text) to authenticated;
