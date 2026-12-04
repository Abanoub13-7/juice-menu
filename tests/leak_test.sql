-- =============================================================================
-- leak_test.sql  -  two-shop isolation test (LOCAL database only, never production)
-- Needs: shop "alharam" (owner A) and a second shop "testshop" created with
-- scripts/create_shop.sql (owner B with global admin login role, barista C),
-- plus a login D that belongs to no shop. See docs/LEAK_TEST.md.
-- Prints PASS/FAIL per check, then a summary. Ends with an error if anything failed.
-- =============================================================================
\set ON_ERROR_STOP off
-- The whole test runs in ONE transaction and is rolled back at the end, so it
-- changes nothing in the database and can be run as many times as you like.
begin;
create temp table _t_res(label text, ok boolean, detail text);

-- run SQL as a given login; returns the error message, or 'NO ERROR'
create or replace function public._t_run(p_uid uuid, p_admin boolean, p_sql text) returns text
language plpgsql as $$
declare msg text := 'NO ERROR';
begin
  if p_uid is null then
    perform set_config('request.jwt.claims', json_build_object('role','anon')::text, true);
    perform set_config('role','anon',true);
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role','authenticated',
        'app_metadata', case when p_admin then json_build_object('role','admin') else '{}'::json end)::text, true);
    perform set_config('role','authenticated',true);
  end if;
  begin
    execute p_sql;
  exception when others then
    msg := sqlerrm;
  end;
  perform set_config('role','postgres',true);
  return msg;
end $$;

create or replace function public._t_expect_fail(p_label text, p_uid uuid, p_admin boolean, p_sql text, p_pattern text default '.') returns void
language plpgsql as $$
declare msg text;
begin
  msg := public._t_run(p_uid, p_admin, p_sql);
  insert into _t_res values (p_label, msg <> 'NO ERROR' and msg ~* p_pattern, msg);
end $$;

create or replace function public._t_expect_ok(p_label text, p_uid uuid, p_admin boolean, p_sql text) returns void
language plpgsql as $$
declare msg text;
begin
  msg := public._t_run(p_uid, p_admin, p_sql);
  insert into _t_res values (p_label, msg = 'NO ERROR', msg);
end $$;

do $$
declare
  ua constant uuid := '860f42cf-6edc-47f1-81cc-d05dbe89ba5d';  -- owner of alharam, login role admin
  ub constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000b';  -- owner of testshop, login role admin
  uc constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000c';  -- barista of testshop
  ud constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000d';  -- belongs to no shop
  ue constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000e';  -- platform admin (test only)
  uf constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000f';  -- login that never confirmed its email
  v_prod text; v_size text; v_cat text; v_addon text;
  v_t1 uuid; v_t2 uuid; v_a1 uuid; v_tok uuid;
  v_alh_before text; v_tst_before text;
  tpl text[]; s text; target text; who text; w uuid; i int;
  v_item jsonb; v_json jsonb; v_msg1 text; v_msg2 text; v_n int; v_n2 int; v_r text;
begin
  -- ---------- reset the second shop so this test can be run again and again ----------
  -- Only "testshop" is touched: its orders go, and its menu is copied fresh from
  -- "alharam" (the same copy that scripts/create_shop.sql makes).
  delete from public.order_items where order_id in (select id from public.orders where shop_id = 'testshop');
  delete from public.orders where shop_id = 'testshop';
  delete from public.menu_catalog    where shop_id = 'testshop';
  delete from public.menu_addons     where shop_id = 'testshop';
  delete from public.menu_categories where shop_id = 'testshop';
  insert into public.menu_categories (shop_id, id, name, image_url, sort_order, is_active)
  select 'testshop', id, name, image_url, sort_order, is_active from public.menu_categories where shop_id = 'alharam';
  insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients,
    category_id, category_name, subcategory_id, subcategory_name, product_sort_order,
    size_sort_order, is_active, product_is_active, seasonal_price)
  select 'testshop', product_id, product_name, size, unit_price, ingredients,
    category_id, category_name, subcategory_id, subcategory_name, product_sort_order,
    size_sort_order, is_active, product_is_active, seasonal_price
  from public.menu_catalog where shop_id = 'alharam';
  insert into public.menu_addons (shop_id, id, name, price, is_active, sort_order)
  select 'testshop', id, name, price, is_active, sort_order from public.menu_addons where shop_id = 'alharam';

  -- ---------- guard: this database must read identity from the request claims ----------
  -- On Supabase auth.uid() does that. A local Postgres needs the small shim described
  -- in docs/LEAK_TEST.md; without it every user looks like the same account and this
  -- test would prove nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true);
  if auth.uid() is distinct from ub then
    raise exception 'auth.uid() does not follow request.jwt.claims (returned %). Install the local auth shim first - docs/LEAK_TEST.md, step 2.', auth.uid();
  end if;
  perform set_config('request.jwt.claims', '', true);

  -- ---------- setup (as owner of the database) ----------
  select product_id, size, category_id into v_prod, v_size, v_cat from public.menu_catalog where shop_id='testshop' order by product_sort_order, size_sort_order limit 1;
  select id into v_addon from public.menu_addons where shop_id='testshop' order by sort_order limit 1;
  v_item := jsonb_build_array(jsonb_build_object('product_id', v_prod, 'size', v_size, 'quantity', 1, 'addon_ids', '[]'::jsonb));
  v_t1 := ((public.create_order(v_item, 'testshop'))->>'id')::uuid;
  v_t2 := ((public.create_order(v_item, 'testshop'))->>'id')::uuid;
  update public.orders set status='preparing' where id=v_t2; update public.orders set status='ready' where id=v_t2; update public.orders set status='completed' where id=v_t2;
  select id into v_a1 from public.orders where shop_id='alharam' order by created_at limit 1;
  if v_a1 is null then   -- a fresh database has no alharam order yet: place one (rolled back at the end)
    select product_id, size into v_prod, v_size from public.menu_catalog where shop_id='alharam' order by product_sort_order, size_sort_order limit 1;
    v_a1 := ((public.create_order(jsonb_build_array(jsonb_build_object('product_id', v_prod, 'size', v_size, 'quantity', 1, 'addon_ids', '[]'::jsonb)), 'alharam'))->>'id')::uuid;
    select product_id, size, category_id into v_prod, v_size, v_cat from public.menu_catalog where shop_id='testshop' order by product_sort_order, size_sort_order limit 1;
  end if;
  select public_token into v_tok from public.orders where id=v_t1;

  select md5(string_agg(id::text||status||total_amount::text, ',' order by id)) into v_alh_before from public.orders where shop_id='alharam';
  select md5(string_agg(product_id||size||unit_price::text||is_active::text, ',' order by product_id,size)) into v_alh_before from public.menu_catalog where shop_id='alharam';
  select md5(string_agg(product_id||size||unit_price::text, ',' order by product_id,size)) into v_tst_before from public.menu_catalog where shop_id='testshop';

  -- ---------- 1. cross-shop: every staff function, both directions ----------
  tpl := array[
    $q$select public.list_orders_shop('%s', 100)$q$,
    $q$select public.list_orders_for_day_shop('%s', now() - interval '30 days', now() + interval '1 day')$q$,
    $q$select public.admin_delete_completed_orders('%s')$q$,
    $q$select public.update_catalog_price('%PROD%', '%SIZE%', 1.00, '%s')$q$,
    $q$select public.admin_update_menu_addon('%ADDON%', 'x', 1.00, true, '%s')$q$,
    $q$select public.admin_set_product_active('%PROD%', false, '%s')$q$,
    $q$select public.admin_set_product_seasonal_price('%PROD%', true, '%s')$q$,
    $q$select public.admin_set_size_active('%PROD%', '%SIZE%', false, '%s')$q$,
    $q$select public.admin_add_size('%PROD%', 'zz-size', 5.00, '%s')$q$,
    $q$select public.admin_update_product('%PROD%', 'hacked', '%CAT%', 'hacked', null, null, null, '%s')$q$,
    $q$select public.admin_create_product_auto('hacked', '%CAT%', 'hacked', '[{"size":"a","unit_price":1}]'::jsonb, null, null, null, '%s')$q$,
    $q$select public.admin_create_product('zz-hack-1', 'hacked', '%CAT%', 'hacked', '[{"size":"a","unit_price":1}]'::jsonb, null, null, null, '%s')$q$,
    $q$select public.admin_get_next_product_id('%s')$q$,
    $q$select public.admin_upsert_menu_category('zz-cat', 'hacked', null, 1, true, '%s')$q$,
    $q$select public.admin_delete_menu_category('%CAT%', '%s')$q$,
    $q$select public.admin_move_menu_category('%CAT%', 1, '%s')$q$,
    $q$select public.get_menu_catalog_admin_v2('%s')$q$,
    $q$select public.get_menu_catalog_admin('%s')$q$,
    $q$select public.get_menu_categories_admin('%s')$q$,
    $q$select public.get_menu_addons_admin('%s')$q$
  ];
  for i in 1..2 loop
    if i = 1 then w := ua; who := 'A(alharam owner)'; target := 'testshop';
    else w := ub; who := 'B(testshop owner)'; target := 'alharam'; end if;
    foreach s in array tpl loop
      -- testshop ids are copies of alharam ids, so the same product/category/add-on ids exist in both shops
      s := replace(replace(replace(replace(replace(s, '%PROD%', v_prod), '%SIZE%', v_size), '%CAT%', v_cat), '%ADDON%', v_addon), '%s', target);
      perform public._t_expect_fail('X-shop '||who||' -> '||target||': '||substr(s, 8, 36), w, true, s, 'Not allowed for this shop');
    end loop;
  end loop;

  -- orders: advance an order of the OTHER shop, and a missing order: same message
  perform public._t_expect_fail('X-shop A advance_order_status on a testshop order', ua, true,
    format($q$select public.advance_order_status(%L::uuid, 'preparing')$q$, v_t1), 'Order not found');
  perform public._t_expect_fail('X-shop B advance_order_status on an alharam order', ub, true,
    format($q$select public.advance_order_status(%L::uuid, 'preparing')$q$, v_a1), 'Order not found');
  v_msg1 := public._t_run(ua, true, format($q$select public.advance_order_status(%L::uuid, 'preparing')$q$, v_t1));
  v_msg2 := public._t_run(ua, true, $q$select public.advance_order_status('00000000-0000-0000-0000-000000000000'::uuid, 'preparing')$q$);
  insert into _t_res values ('Same error text for "other shop" and "no such order"', v_msg1 = v_msg2, v_msg1||' / '||v_msg2);

  -- ---------- 2. no shop at all / anonymous ----------
  perform public._t_expect_fail('D (no shop) list_orders_shop alharam', ud, false, $q$select public.list_orders_shop('alharam', 100)$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('D (no shop) list_orders_shop testshop', ud, false, $q$select public.list_orders_shop('testshop', 100)$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('D (no shop, even with admin login role) update price alharam', ud, true, $q$select public.update_catalog_price('x','y',1,'alharam')$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('D (no shop) advance an alharam order', ud, false, format($q$select public.advance_order_status(%L::uuid, 'preparing')$q$, v_a1), 'Order not found');
  perform public._t_expect_fail('anon list_orders_shop', null, false, $q$select public.list_orders_shop('alharam', 100)$q$, 'Authentication required|permission denied');
  perform public._t_expect_fail('anon advance_order_status', null, false, $q$select public.advance_order_status('00000000-0000-0000-0000-000000000000'::uuid,'preparing')$q$, 'Authentication required|permission denied|Order not found');
  perform public._t_expect_fail('anon update_catalog_price', null, false, $q$select public.update_catalog_price('x','y',1,'alharam')$q$, 'permission denied|Authentication required');
  perform public._t_expect_fail('anon admin_delete_completed_orders', null, false, $q$select public.admin_delete_completed_orders('alharam')$q$, 'permission denied|Authentication required');

  -- ---------- 3. role inside the right shop ----------
  perform public._t_expect_fail('C (barista of testshop) cannot change prices in own shop', uc, false, format($q$select public.update_catalog_price(%L, %L, 1.00, 'testshop')$q$, v_prod, v_size), 'Not allowed for this shop');
  perform public._t_expect_fail('C (barista) cannot delete completed orders in own shop', uc, false, $q$select public.admin_delete_completed_orders('testshop')$q$, 'Not allowed for this shop');
  perform public._t_expect_ok('C (barista) CAN read own shop orders', uc, false, $q$select public.list_orders_shop('testshop', 100)$q$);
  perform public._t_expect_ok('C (barista) CAN advance own shop order', uc, false, format($q$select public.advance_order_status(%L::uuid, 'preparing')$q$, v_t1));

  -- ---------- 4. direct table access ----------
  if has_table_privilege('authenticated', 'public.orders', 'select') then
    insert into _t_res values ('Direct table reads closed (run the lock step first)', false, 'authenticated can still SELECT orders');
  else
    perform public._t_expect_fail('authenticated direct select orders', ua, true, $q$select * from public.orders$q$, 'permission denied');
    perform public._t_expect_fail('authenticated direct select order_items', ua, true, $q$select * from public.order_items$q$, 'permission denied');
    perform public._t_expect_fail('anon direct select orders', null, false, $q$select * from public.orders$q$, 'permission denied');
  end if;
  perform public._t_expect_fail('authenticated direct select menu_catalog', ua, true, $q$select * from public.menu_catalog$q$, 'permission denied');
  perform public._t_expect_fail('anon direct insert shop_members', null, false, $q$insert into public.shop_members values ('alharam', gen_random_uuid(), 'owner')$q$, 'permission denied');
  perform public._t_expect_fail('authenticated direct insert shop_members', ua, true, $q$insert into public.shop_members values ('testshop', 'aaaaaaaa-0000-0000-0000-00000000000d', 'owner')$q$, 'permission denied');

  -- ---------- 5. nothing changed, and the right people can still work ----------
  select md5(string_agg(product_id||size||unit_price::text||is_active::text, ',' order by product_id,size)) into v_msg1 from public.menu_catalog where shop_id='alharam';
  insert into _t_res values ('alharam catalog unchanged after all attacks', v_msg1 = v_alh_before, '');
  select md5(string_agg(product_id||size||unit_price::text, ',' order by product_id,size)) into v_msg1 from public.menu_catalog where shop_id='testshop';
  insert into _t_res values ('testshop catalog unchanged after all attacks', v_msg1 = v_tst_before, '');
  select count(*) into v_n from public.orders where id = v_t2 and status = 'completed';
  insert into _t_res values ('testshop completed order not deleted by A', v_n = 1, '');
  select count(*) into v_n from public.orders where id = v_a1;
  insert into _t_res values ('alharam order still exists', v_n = 1, '');
  select count(*) into v_n from public.menu_catalog where product_id = 'zz-hack-1' or product_name = 'hacked';
  insert into _t_res values ('no product created by an attacker', v_n = 0, '');

  perform public._t_expect_ok('B CAN change a price in testshop', ub, true, format($q$select public.update_catalog_price(%L, %L, 77.00, 'testshop')$q$, v_prod, v_size));
  perform public._t_expect_ok('A CAN list own alharam orders', ua, true, $q$select public.list_orders_shop('alharam', 100)$q$);
  perform public._t_expect_ok('A CAN read the admin catalog of alharam', ua, true, $q$select public.get_menu_catalog_admin_v2('alharam')$q$);
  select count(*) into v_n from public.menu_catalog where shop_id='alharam' and product_id=v_prod and size=v_size and unit_price = 77.00;
  insert into _t_res values ('B price change did not leak into alharam', v_n = 0, '');

  -- B's own feed has only testshop orders, A's feed only alharam orders
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  v_json := public.list_orders_shop('testshop', 100);
  perform set_config('role','postgres',true);
  insert into _t_res values ('B feed holds testshop orders only', jsonb_array_length(v_json) >= 2 and not exists (select 1 from jsonb_array_elements(v_json) e where e->>'shop_id' <> 'testshop'), jsonb_array_length(v_json)::text);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  v_json := public.list_orders_shop('alharam', 100);
  perform set_config('role','postgres',true);
  insert into _t_res values ('A feed holds alharam orders only', not exists (select 1 from jsonb_array_elements(v_json) e where e->>'shop_id' <> 'alharam'), jsonb_array_length(v_json)::text);

  -- ---------- 6. customers ----------
  perform public._t_expect_ok('anon can open an order by its token', null, false, format($q$select public.get_order_by_token(%L::uuid)$q$, v_tok));
  select public._t_run(null, false, format($q$select public.get_order_by_token(%L::uuid)$q$, v_tok)) into v_msg1;
  select (select count(*) from public.get_shop_by_slug('testshop')) into v_n;
  insert into _t_res values ('get_shop_by_slug returns the shop when active', v_n = 1, '');
  update public.shops set is_active = false where id='testshop';
  select (select count(*) from public.get_shop_by_slug('testshop')) into v_n;
  insert into _t_res values ('get_shop_by_slug returns nothing when the shop is switched off', v_n = 0, '');
  perform public._t_expect_fail('anon cannot order from a switched-off shop', null, false, format($q$select public.create_order(%L::jsonb, 'testshop')$q$, v_item), 'Unknown or inactive shop');
  update public.shops set is_active = true where id='testshop';
  perform public._t_expect_fail('anon cannot order from a shop that does not exist', null, false, format($q$select public.create_order(%L::jsonb, 'no-such-shop')$q$, v_item), 'Unknown or inactive shop');
  -- an order cannot be placed with another shop's product id
  perform public._t_expect_fail('order with a product id that only exists in another shop is refused', null, false,
    format($q$select public.create_order(%L::jsonb, 'testshop')$q$, jsonb_build_array(jsonb_build_object('product_id','zz-only-elsewhere','size',v_size,'quantity',1,'addon_ids','[]'::jsonb))), '.');

  -- ---------- 7. staff management: my_shops, staff_list, staff_set_role, staff_remove ----------
  -- my_shops: each login sees exactly its own shops with its own role
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select count(*), min(shop_id), min(role) into v_n, v_r, v_msg1 from public.my_shops();
  perform set_config('role','postgres',true);
  insert into _t_res values ('my_shops: A sees only alharam as owner', v_n = 1 and v_r = 'alharam' and v_msg1 = 'owner', v_n||' '||coalesce(v_r,'')||' '||coalesce(v_msg1,''));
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select count(*), min(role) into v_n, v_r from public.my_shops();
  perform set_config('role','postgres',true);
  insert into _t_res values ('my_shops: C sees only testshop as barista', v_n = 1 and v_r = 'barista', v_n||' '||coalesce(v_r,''));
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select count(*) into v_n from public.my_shops();
  perform set_config('role','postgres',true);
  insert into _t_res values ('my_shops: D (no shop) gets nothing', v_n = 0, v_n::text);
  perform public._t_expect_fail('anon my_shops', null, false, $q$select * from public.my_shops()$q$, 'Authentication required|permission denied');

  -- staff_list: own shop only, never another shop
  perform public._t_expect_ok('A (owner) can list alharam staff', ua, true, $q$select * from public.staff_list('alharam')$q$);
  perform public._t_expect_ok('B (owner) can list testshop staff', ub, true, $q$select * from public.staff_list('testshop')$q$);
  perform public._t_expect_fail('X-shop A -> staff_list(testshop)', ua, true, $q$select * from public.staff_list('testshop')$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('X-shop B -> staff_list(alharam)', ub, true, $q$select * from public.staff_list('alharam')$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('C (barista) cannot list staff', uc, false, $q$select * from public.staff_list('testshop')$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('D (no shop) staff_list testshop', ud, false, $q$select * from public.staff_list('testshop')$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('anon staff_list', null, false, $q$select * from public.staff_list('testshop')$q$, 'Authentication required|permission denied');
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select count(*), count(email) into v_n, v_n2 from public.staff_list('testshop');
  perform set_config('role','postgres',true);
  insert into _t_res values ('staff_list returns both members with their emails', v_n = 2 and v_n2 = 2, v_n||'/'||v_n2);

  -- staff_set_role / staff_remove: owner only, and never across shops
  perform public._t_expect_fail('X-shop B -> staff_set_role on alharam owner', ub, true, format($q$select public.staff_set_role('alharam', %L::uuid, 'barista')$q$, ua), 'Not allowed for this shop');
  perform public._t_expect_fail('X-shop B -> staff_remove alharam owner', ub, true, format($q$select public.staff_remove('alharam', %L::uuid)$q$, ua), 'Not allowed for this shop');
  perform public._t_expect_fail('X-shop A -> staff_set_role on testshop owner', ua, true, format($q$select public.staff_set_role('testshop', %L::uuid, 'barista')$q$, ub), 'Not allowed for this shop');
  perform public._t_expect_fail('C (barista) cannot change roles', uc, false, format($q$select public.staff_set_role('testshop', %L::uuid, 'owner')$q$, uc), 'Not allowed for this shop');
  perform public._t_expect_fail('C (barista) cannot remove staff', uc, false, format($q$select public.staff_remove('testshop', %L::uuid)$q$, ub), 'Not allowed for this shop');
  perform public._t_expect_fail('D (no shop) cannot change roles', ud, false, format($q$select public.staff_set_role('testshop', %L::uuid, 'owner')$q$, ud), 'Not allowed for this shop');
  perform public._t_expect_fail('anon staff_remove', null, false, format($q$select public.staff_remove('testshop', %L::uuid)$q$, ub), 'Authentication required|permission denied');
  perform public._t_expect_fail('last owner cannot demote himself', ub, true, format($q$select public.staff_set_role('testshop', %L::uuid, 'barista')$q$, ub), 'at least one owner');
  perform public._t_expect_fail('last owner cannot remove himself', ub, true, format($q$select public.staff_remove('testshop', %L::uuid)$q$, ub), 'at least one owner');
  perform public._t_expect_fail('staff_set_role on a non-member', ub, true, format($q$select public.staff_set_role('testshop', %L::uuid, 'barista')$q$, ud), 'not a member');

  -- a real promotion works; an admin may look at the staff list
  -- (this one check changes if the answer is "only the owner may see the staff list")
  perform public._t_expect_ok('B promotes C to admin', ub, true, format($q$select public.staff_set_role('testshop', %L::uuid, 'admin')$q$, uc));
  select m.role into v_r from public.shop_members m where m.shop_id = 'testshop' and m.user_id = uc;
  insert into _t_res values ('C is admin in testshop now', v_r = 'admin', coalesce(v_r,''));
  perform public._t_expect_ok('admin C can list staff', uc, false, $q$select * from public.staff_list('testshop')$q$);
  perform public._t_expect_ok('B removes C from testshop', ub, true, format($q$select public.staff_remove('testshop', %L::uuid)$q$, uc));
  select count(*) into v_n from public.shop_members where shop_id = 'testshop';
  insert into _t_res values ('testshop has one member left', v_n = 1, v_n::text);
  insert into public.shop_members (shop_id, user_id, role) values ('testshop', uc, 'barista')
    on conflict (shop_id, user_id) do update set role = excluded.role;

  -- alharam membership untouched by everything above
  select count(*), min(role) into v_n, v_r from public.shop_members where shop_id = 'alharam';
  insert into _t_res values ('alharam still has exactly one owner', v_n = 1 and v_r = 'owner', v_n||' '||coalesce(v_r,''));


  -- ---------- 8. shops and staff: platform_admins, shop_create, staff_add ----------
  -- The local stand-in for Supabase's auth.users needs the column the real one has,
  -- and the test logins need to look confirmed (except the one that must not be).
  alter table auth.users add column if not exists email_confirmed_at timestamptz;
  update auth.users set email_confirmed_at = now() where email_confirmed_at is null;
  insert into auth.users (id, email, email_confirmed_at) values (ue, 'admin-e@test.local', now()) on conflict (id) do nothing;
  insert into auth.users (id, email, email_confirmed_at) values (uf, 'unconfirmed-f@test.local', null) on conflict (id) do nothing;
  update auth.users set email_confirmed_at = null where id = uf;
  -- one platform admin for this run; the seeded production row is A, so it goes
  delete from public.platform_admins;
  insert into public.platform_admins (user_id, note) values (ue, 'test');

  -- creating a shop is platform-admin only
  perform public._t_expect_fail('A (shop owner, not platform admin) cannot create a shop', ua, true,
    $q$select public.shop_create('testshop2','محل تجريبي','Test 2','0100','عنوان','alharam','nobody@test.local')$q$, 'Not allowed');
  perform public._t_expect_fail('anon cannot create a shop', null, false,
    $q$select public.shop_create('testshop2','x','x',null,null,'alharam','nobody@test.local')$q$, 'permission denied|Authentication required');
  perform public._t_expect_ok('E (platform admin) creates testshop2 for D in one call', ue, false,
    $q$select public.shop_create('testshop2','محل تجريبي','Test 2','0100','عنوان','alharam','nobody@test.local')$q$);
  select count(*) into v_n from public.shops where id = 'testshop2';
  select count(*) into v_n2 from public.shop_members where shop_id = 'testshop2' and user_id = ud and role = 'owner';
  insert into _t_res values ('testshop2 exists with D as its only owner', v_n = 1 and v_n2 = 1, v_n||'/'||v_n2);
  select count(*) into v_n from public.menu_catalog where shop_id = 'testshop2';
  select count(*) into v_n2 from public.menu_catalog where shop_id = 'alharam';
  insert into _t_res values ('testshop2 menu is a copy of alharam', v_n = v_n2 and v_n > 0, v_n||'/'||v_n2);

  perform public._t_expect_fail('the same shop id cannot be created twice', ue, false,
    format($q$select public.shop_create('testshop2','x','x',null,null,null,%L)$q$, 'nobody@test.local'), 'already exists');
  perform public._t_expect_fail('shop_create with an email that has no login', ue, false,
    $q$select public.shop_create('testshop3','x','x',null,null,null,'ghost@test.local')$q$, 'no login');
  perform public._t_expect_fail('shop_create with an unconfirmed login', ue, false,
    $q$select public.shop_create('testshop3','x','x',null,null,null,'unconfirmed-f@test.local')$q$, 'not confirmed');
  perform public._t_expect_fail('shop_create with a source shop that does not exist', ue, false,
    $q$select public.shop_create('testshop3','x','x',null,null,'nope','nobody@test.local')$q$, 'does not exist');
  perform public._t_expect_fail('shop_create with a bad shop id', ue, false,
    $q$select public.shop_create('Bad Id!','x','x',null,null,null,'nobody@test.local')$q$, 'lowercase letters');
  select count(*) into v_n from public.shops where id in ('testshop3', 'bad id!');
  insert into _t_res values ('no half-created shop after the refused attempts', v_n = 0, v_n::text);
  perform public._t_expect_ok('E creates testshop3 with an empty menu', ue, false,
    $q$select public.shop_create('testshop3','محل تالت','Test 3',null,null,'','nobody@test.local')$q$);
  select count(*) into v_n from public.menu_catalog where shop_id = 'testshop3';
  insert into _t_res values ('testshop3 was created with an empty menu', v_n = 0, v_n::text);

  -- the owner of the new shops sees them, and nobody else does
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select count(*), count(*) filter (where role = 'owner') into v_n, v_n2 from public.my_shops();
  perform set_config('role','postgres',true);
  insert into _t_res values ('D sees exactly the two shops he owns', v_n = 2 and v_n2 = 2, v_n||'/'||v_n2);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select count(*) into v_n from public.my_shops();
  perform set_config('role','postgres',true);
  insert into _t_res values ('A still sees only alharam', v_n = 1, v_n::text);

  -- staff_add: attach an existing login, owner only (plus the platform admin)
  perform public._t_expect_ok('B adds D to testshop by email', ub, true, $q$select public.staff_add('testshop','nobody@test.local','barista')$q$);
  select m.role into v_r from public.shop_members m where m.shop_id = 'testshop' and m.user_id = ud;
  insert into _t_res values ('D is a barista in testshop now', v_r = 'barista', coalesce(v_r,''));
  perform public._t_expect_ok('adding the same person again updates the role', ub, true, $q$select public.staff_add('testshop','NOBODY@test.local','admin')$q$);
  select m.role into v_r from public.shop_members m where m.shop_id = 'testshop' and m.user_id = ud;
  insert into _t_res values ('the role was updated, not duplicated', v_r = 'admin', coalesce(v_r,''));
  perform public._t_expect_fail('staff_add with an email that has no login', ub, true, $q$select public.staff_add('testshop','ghost@test.local','barista')$q$, 'no login');
  perform public._t_expect_fail('staff_add with an unconfirmed login', ub, true, $q$select public.staff_add('testshop','unconfirmed-f@test.local','barista')$q$, 'not confirmed');
  perform public._t_expect_fail('staff_add with a role that does not exist', ub, true, $q$select public.staff_add('testshop','owner-b@test.local','boss')$q$, 'not allowed');
  perform public._t_expect_fail('C (barista) cannot add staff', uc, false, $q$select public.staff_add('testshop','nobody@test.local','barista')$q$, 'Not allowed for this shop');
  perform public._t_expect_fail('A cannot add staff to another shop', ua, true, $q$select public.staff_add('testshop','nobody@test.local','barista')$q$, 'Not allowed for this shop');
  perform public._t_expect_ok('the platform admin can add staff to any shop', ue, false, $q$select public.staff_add('testshop3','barista-b@test.local','barista')$q$);
  perform public._t_expect_fail('anon cannot add staff', null, false, $q$select public.staff_add('testshop','nobody@test.local','barista')$q$, 'permission denied|Authentication required');

  -- the app asks this to decide whether to show "create a shop"
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select case when public.am_i_platform_admin() then 1 else 0 end into v_n;
  perform set_config('role','postgres',true);
  insert into _t_res values ('am_i_platform_admin: true for E', v_n = 1, v_n::text);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role','authenticated')::text, true); perform set_config('role','authenticated',true);
  select case when public.am_i_platform_admin() then 1 else 0 end into v_n;
  perform set_config('role','postgres',true);
  insert into _t_res values ('am_i_platform_admin: false for A', v_n = 0, v_n::text);

  -- nothing above touched the real shop
  select count(*) into v_n from public.shop_members where shop_id = 'alharam';
  select count(*) into v_n2 from public.menu_catalog where shop_id = 'alharam';
  insert into _t_res values ('alharam untouched by the shop and staff tests', v_n = 1 and v_n2 > 0, v_n||'/'||v_n2);

end $$;

select case when ok then 'PASS' else 'FAIL' end as result, label, case when ok then '' else detail end as detail
from _t_res order by ok, label;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from _t_res;

-- nothing above is kept: every insert, update and delete in this file is undone here
rollback;

-- The test shop, its logins and the helper functions are permanent objects and are
-- removed by tests/leak_cleanup.sql when you are finished testing.
