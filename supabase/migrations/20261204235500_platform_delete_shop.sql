-- Deleting a whole shop from the platform dashboard.
--
-- Two functions: one that reports what would go with the shop (the dialog shows
-- those numbers before anything happens), and one that removes the shop and
-- everything scoped to it in a single transaction.
--
-- The owner's login is deliberately left alone: only the membership row goes, so
-- the account keeps its password and its sessions. It simply belongs to no shop
-- afterwards.
--
-- Concurrency: the delete takes the shop row FOR UPDATE first. A second delete of
-- the same shop waits there, then finds nothing and fails with 'Shop not found'.
-- An order arriving at the same moment waits on the same row, so it can never be
-- inserted into a shop that is being removed.

create or replace function public.platform_shop_impact(p_shop_id text)
returns table (
  shop_id text,
  name_ar text,
  products integer,
  categories integer,
  addons integer,
  staff integer,
  orders integer
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id,
           s.name_ar,
           (select count(*)::int from public.menu_catalog c where c.shop_id = s.id),
           (select count(*)::int from public.menu_categories c where c.shop_id = s.id),
           (select count(*)::int from public.menu_addons a where a.shop_id = s.id),
           (select count(*)::int from public.shop_members m where m.shop_id = s.id),
           (select count(*)::int from public.orders o where o.shop_id = s.id)
    from public.shops s
    where s.id = btrim(coalesce(p_shop_id, ''));

  if not found then
    raise exception 'Shop not found';
  end if;
end;
$function$;

revoke all on function public.platform_shop_impact(text) from public, anon;
grant execute on function public.platform_shop_impact(text) to authenticated, service_role;

create or replace function public.platform_delete_shop(p_shop_id text, p_confirm text)
returns table (
  shop_id text,
  name_ar text,
  deleted_products integer,
  deleted_categories integer,
  deleted_addons integer,
  deleted_staff integer,
  deleted_orders integer,
  deleted_order_items integer
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_shop public.shops;
  v_products integer;
  v_categories integer;
  v_addons integer;
  v_staff integer;
  v_orders integer;
  v_items integer;
begin
  perform public.assert_platform_admin();

  -- The lock is what makes a double delete impossible: the second caller waits
  -- here and then sees no row at all.
  select * into v_shop from public.shops s where s.id = btrim(coalesce(p_shop_id, '')) for update;
  if not found then
    raise exception 'Shop not found';
  end if;

  -- The dialog asks for the shop name or its slug typed back, so a stray tap
  -- cannot delete a shop.
  if btrim(coalesce(p_confirm, '')) not in (v_shop.id, btrim(v_shop.name_ar)) then
    raise exception 'Confirmation does not match the shop name';
  end if;

  -- Every column below is qualified on purpose: the OUT parameters carry the same
  -- names as the columns, and an unqualified one would compare the wrong thing.
  select count(*)::int into v_products from public.menu_catalog c where c.shop_id = v_shop.id;
  select count(*)::int into v_categories from public.menu_categories c where c.shop_id = v_shop.id;
  select count(*)::int into v_addons from public.menu_addons a where a.shop_id = v_shop.id;
  select count(*)::int into v_staff from public.shop_members m where m.shop_id = v_shop.id;
  select count(*)::int into v_orders from public.orders o where o.shop_id = v_shop.id;
  select count(*)::int into v_items
    from public.order_items i join public.orders o on o.id = i.order_id
   where o.shop_id = v_shop.id;

  -- orders has no cascade from shops, so it goes first; order_items follows it.
  delete from public.orders o where o.shop_id = v_shop.id;
  -- the menu tables and shop_members cascade from here.
  delete from public.shops s where s.id = v_shop.id;

  return query select v_shop.id, v_shop.name_ar, v_products, v_categories, v_addons, v_staff, v_orders, v_items;
end;
$function$;

revoke all on function public.platform_delete_shop(text, text) from public, anon;
grant execute on function public.platform_delete_shop(text, text) to authenticated, service_role;
