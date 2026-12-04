-- =============================================================================
-- create_shop.sql  -  creates a new shop in ONE run.
-- Supabase SQL Editor: edit ONLY the 7 values between the two "EDIT HERE" lines,
-- then Run. It does everything or nothing (one transaction): if any check fails
-- you get a red error and nothing is written.
--
-- It creates: the shop row, the people who may work in it (shop_members), and a
-- COPY of another shop's menu (categories, products and sizes with prices, add-ons).
-- It never touches the source shop, orders, or any other shop.
--
-- After it runs, the new shop is live at  /s/<shop id>  (for example /s/giza).
-- Staff sign in at /s/<shop id>/barista/login with accounts that already exist
-- in Supabase (Authentication > Users). Create the user there first.
-- To switch a shop off later:  update public.shops set is_active = false where id = '<shop id>';
-- =============================================================================
do $$
declare
  -- ---------------------------- EDIT HERE ----------------------------------
  v_shop_id    text  := 'giza';                      -- lowercase letters, digits, dashes, 2-40 chars. Becomes the web address.
  v_name_ar    text  := 'سويت درينك الجيزة';         -- Arabic name shown to customers
  v_name_en    text  := 'Sweet Drink Giza';          -- English name
  v_phone      text  := '01000000000';
  v_address    text  := 'عنوان الفرع';
  v_copy_from  text  := 'alharam';                   -- shop whose menu is copied. Use '' for an empty menu.
  v_members    jsonb := '[{"email": "owner@example.com", "role": "owner"}]'::jsonb;  -- roles: owner, admin, barista
  -- ---------------------------- EDIT HERE ----------------------------------
  m jsonb;
  v_uid uuid;
  n_cat int := 0; n_prod int := 0; n_add int := 0; n_mem int := 0;
begin
  if v_shop_id !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'Shop id must be 2-40 characters: lowercase letters, digits and dashes only (got "%")', v_shop_id;
  end if;
  if exists (select 1 from public.shops where id = v_shop_id) then
    raise exception 'A shop with id "%" already exists. Nothing was changed.', v_shop_id;
  end if;
  if nullif(btrim(v_name_ar), '') is null then
    raise exception 'The Arabic name is required';
  end if;
  if nullif(btrim(v_copy_from), '') is not null
     and not exists (select 1 from public.shops where id = v_copy_from) then
    raise exception 'Source shop "%" does not exist', v_copy_from;
  end if;
  if jsonb_typeof(v_members) <> 'array' or jsonb_array_length(v_members) = 0 then
    raise exception 'Add at least one member (an owner)';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_members) e where e->>'role' = 'owner') then
    raise exception 'At least one member must have the role owner';
  end if;

  -- every member must already have a login
  for m in select value from jsonb_array_elements(v_members) loop
    if (m->>'role') not in ('owner', 'admin', 'barista') then
      raise exception 'Role "%" is not allowed (owner, admin or barista)', m->>'role';
    end if;
    select id into v_uid from auth.users where lower(email) = lower(btrim(m->>'email'));
    if v_uid is null then
      raise exception 'No Supabase user with email "%". Create it first in Authentication > Users.', m->>'email';
    end if;
  end loop;

  insert into public.shops (id, name_ar, name_en, phone, address, description)
  values (v_shop_id, btrim(v_name_ar), nullif(btrim(v_name_en), ''), nullif(btrim(v_phone), ''),
          nullif(btrim(v_address), ''),
          'المنيو الرقمي الرسمي لـ ' || coalesce(nullif(btrim(v_name_en), ''), btrim(v_name_ar)));

  for m in select value from jsonb_array_elements(v_members) loop
    select id into v_uid from auth.users where lower(email) = lower(btrim(m->>'email'));
    insert into public.shop_members (shop_id, user_id, role)
    values (v_shop_id, v_uid, m->>'role')
    on conflict (shop_id, user_id) do update set role = excluded.role;
    n_mem := n_mem + 1;
  end loop;

  if nullif(btrim(v_copy_from), '') is not null then
    insert into public.menu_categories (shop_id, id, name, image_url, sort_order, is_active)
    select v_shop_id, id, name, image_url, sort_order, is_active
    from public.menu_categories where shop_id = v_copy_from;
    get diagnostics n_cat = row_count;

    insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients,
      category_id, category_name, subcategory_id, subcategory_name, product_sort_order,
      size_sort_order, is_active, product_is_active, seasonal_price)
    select v_shop_id, product_id, product_name, size, unit_price, ingredients,
      category_id, category_name, subcategory_id, subcategory_name, product_sort_order,
      size_sort_order, is_active, product_is_active, seasonal_price
    from public.menu_catalog where shop_id = v_copy_from;
    get diagnostics n_prod = row_count;

    insert into public.menu_addons (shop_id, id, name, price, is_active, sort_order)
    select v_shop_id, id, name, price, is_active, sort_order
    from public.menu_addons where shop_id = v_copy_from;
    get diagnostics n_add = row_count;
  end if;

  raise notice 'DONE. Shop "%" created: % member(s), % categories, % product-size rows, % add-ons copied.',
    v_shop_id, n_mem, n_cat, n_prod, n_add;
  raise notice 'Address: /s/%   Staff login: /s/%/barista/login', v_shop_id, v_shop_id;
end;
$$;
