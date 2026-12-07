-- Forward migration applied 2026-12-05 (additive).
-- Per-product, per-size add-on availability + add-on create/delete.

-- Per-product add-on availability + add-on create/delete.
-- Additive only: no existing row changes value. A product with no rows in
-- menu_product_addons keeps every add-on available, so the live menu is
-- unchanged until the owner unchecks something for a product.

create table if not exists public.menu_product_addons (
  shop_id    text not null references public.shops(id) on delete cascade,
  product_id text not null,
  addon_id   text not null,
  allowed    boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (shop_id, product_id, addon_id),
  foreign key (shop_id, addon_id) references public.menu_addons(shop_id, id) on delete cascade
);

alter table public.menu_product_addons enable row level security;
revoke all on public.menu_product_addons from anon, authenticated;

create or replace function public.admin_create_menu_addon(
  p_shop_id text,
  p_name text,
  p_price numeric,
  p_sort_order integer default null,
  p_id text default null
) returns text
language plpgsql security definer set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare v_id text; v_sort integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(btrim(p_name), '') is null or char_length(btrim(p_name)) > 80 then
    raise exception 'Invalid add-on details';
  end if;
  if p_price is null or p_price::text in ('NaN', 'Infinity', '-Infinity')
     or p_price < 0 or p_price <> round(p_price, 2) or p_price > 999999.99 then
    raise exception 'Invalid add-on price';
  end if;
  v_id := lower(btrim(coalesce(p_id, '')));
  if v_id = '' then
    v_id := 'addon-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  end if;
  if v_id !~ '^[a-z0-9_-]+$' or char_length(v_id) > 40 then
    raise exception 'Invalid add-on id';
  end if;
  if exists (select 1 from public.menu_addons where shop_id = p_shop_id and id = v_id) then
    raise exception 'Add-on id already used';
  end if;
  v_sort := coalesce(p_sort_order,
                     (select coalesce(max(sort_order), 0) + 10 from public.menu_addons where shop_id = p_shop_id));
  insert into public.menu_addons (shop_id, id, name, price, is_active, sort_order, updated_at)
  values (p_shop_id, v_id, btrim(p_name), p_price, true, v_sort, now());
  return v_id;
end;
$$;

create or replace function public.admin_delete_menu_addon(p_id text, p_shop_id text default 'alharam')
returns integer
language plpgsql security definer set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare changed integer; v_active boolean;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(btrim(p_id), '') is null then raise exception 'Add-on is required'; end if;
  select is_active into v_active from public.menu_addons where shop_id = p_shop_id and id = btrim(p_id);
  if v_active is null then raise exception 'Add-on not found'; end if;
  if v_active then raise exception 'Add-on is active'; end if;
  delete from public.menu_product_addons where shop_id = p_shop_id and addon_id = btrim(p_id);
  delete from public.menu_addons where shop_id = p_shop_id and id = btrim(p_id);
  get diagnostics changed = row_count;
  return changed;
end;
$$;

-- A database that already carries the size-aware version below has a function with a
-- different return type, and Postgres refuses to replace a function in place when its
-- return type changes (SQLSTATE 42P13). Dropping the old one first is what lets this file
-- run both on a fresh branch and on a database that already has the newer shape; the
-- size-aware version is created further down this same file.
drop function if exists public.get_product_addons_admin(text);

create or replace function public.get_product_addons_admin(p_shop_id text default 'alharam')
returns table(product_id text, addon_id text, allowed boolean)
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select pa.product_id, pa.addon_id, pa.allowed
    from public.menu_product_addons as pa
   where pa.shop_id = p_shop_id
   order by pa.product_id, pa.addon_id;
end;
$$;

create or replace function public.admin_set_product_addons(
  p_product_id text,
  p_addon_ids text[],
  p_shop_id text default 'alharam'
) returns integer
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
declare v_ids text[]; v_rows integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_product_id), '') is null then raise exception 'Product is required'; end if;
  if not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = btrim(p_product_id)) then
    raise exception 'Product not found';
  end if;
  v_ids := coalesce(p_addon_ids, array[]::text[]);
  if exists (
    select 1 from unnest(v_ids) as t(id)
     where not exists (select 1 from public.menu_addons as a where a.shop_id = p_shop_id and a.id = t.id)
  ) then
    raise exception 'Unknown add-on';
  end if;
  delete from public.menu_product_addons where shop_id = p_shop_id and product_id = btrim(p_product_id);
  insert into public.menu_product_addons (shop_id, product_id, addon_id, allowed)
  select p_shop_id, btrim(p_product_id), a.id, a.id = any(v_ids)
    from public.menu_addons as a
   where a.shop_id = p_shop_id;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

create or replace function public.get_menu_product_addons(p_slug text)
returns table(product_id text, addon_id text)
language sql security definer set search_path to 'pg_catalog', 'public' stable
as $$
  select pa.product_id, pa.addon_id
    from public.menu_product_addons as pa
    join public.shops as s on s.id = pa.shop_id
   where s.id = p_slug
     and not pa.allowed;
$$;

grant execute on function public.get_menu_product_addons(text) to anon, authenticated;

-- size-aware version (replaces admin_set_product_addons / get_menu_product_addons / get_product_addons_admin)
-- Size-aware per-product add-on availability.
-- One row per (product, add-on) that the owner has changed; no row means the
-- add-on is offered on every size, so the live menu is unchanged until he edits.

alter table public.menu_product_addons add column if not exists allowed_sizes text[];

drop function if exists public.admin_set_product_addons(text, text[], text);
drop function if exists public.get_menu_product_addons(text);
drop function if exists public.get_product_addons_admin(text);

create or replace function public.admin_set_product_addons(
  p_product_id text,
  p_allowed jsonb,
  p_shop_id text default 'alharam'
) returns integer
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
declare
  v_product text := btrim(p_product_id);
  v_sizes text[];
  v_key text;
  v_list jsonb;
  v_rows integer := 0;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(v_product, '') is null then raise exception 'Product is required'; end if;
  select array_agg(distinct size) into v_sizes
    from public.menu_catalog where shop_id = p_shop_id and product_id = v_product;
  if v_sizes is null then raise exception 'Product not found'; end if;
  if p_allowed is null or jsonb_typeof(p_allowed) <> 'object' then raise exception 'Invalid add-on selection'; end if;

  delete from public.menu_product_addons where shop_id = p_shop_id and product_id = v_product;

  for v_key, v_list in select key, value from jsonb_each(p_allowed)
  loop
    if not exists (select 1 from public.menu_addons a where a.shop_id = p_shop_id and a.id = v_key) then
      raise exception 'Unknown add-on';
    end if;
    if jsonb_typeof(v_list) <> 'array' then raise exception 'Invalid add-on selection'; end if;
    if exists (
      select 1 from jsonb_array_elements(v_list) as e(v)
       where jsonb_typeof(e.v) <> 'string' or not ((e.v #>> '{}') = any(v_sizes))
    ) then
      raise exception 'Unknown size for add-on';
    end if;
    -- An empty list means the add-on is off for this product; a full list is the default and stores nothing.
    if jsonb_array_length(v_list) = 0 then
      insert into public.menu_product_addons (shop_id, product_id, addon_id, allowed, allowed_sizes)
      values (p_shop_id, v_product, v_key, false, null);
      v_rows := v_rows + 1;
    elsif jsonb_array_length(v_list) < array_length(v_sizes, 1) then
      insert into public.menu_product_addons (shop_id, product_id, addon_id, allowed, allowed_sizes)
      values (p_shop_id, v_product, v_key, true, array(select e.v #>> '{}' from jsonb_array_elements(v_list) as e(v) order by 1));
      v_rows := v_rows + 1;
    end if;
  end loop;
  return v_rows;
end;
$$;

create or replace function public.get_menu_product_addons(p_slug text)
returns table(product_id text, addon_id text, allowed boolean, allowed_sizes text[])
language sql security definer set search_path to 'pg_catalog', 'public' stable
as $$
  select pa.product_id, pa.addon_id, pa.allowed, pa.allowed_sizes
    from public.menu_product_addons as pa
    join public.shops as s on s.id = pa.shop_id
   where s.id = p_slug;
$$;

create or replace function public.get_product_addons_admin(p_shop_id text default 'alharam')
returns table(product_id text, addon_id text, allowed boolean, allowed_sizes text[])
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select pa.product_id, pa.addon_id, pa.allowed, pa.allowed_sizes
    from public.menu_product_addons as pa
   where pa.shop_id = p_shop_id
   order by pa.product_id, pa.addon_id;
end;
$$;

grant execute on function public.get_menu_product_addons(text) to anon, authenticated;

-- create_order: refuse an add-on that is off for this product/size
CREATE OR REPLACE FUNCTION public.create_order(p_items jsonb, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  item jsonb;
  catalog_row record;
  new_order public.orders;
  item_quantity integer;
  item_size text;
  item_product_id text;
  item_notes text;
  item_addon_ids jsonb;
  item_addons jsonb;
  item_addons_total numeric(10,2);
  matched_addons integer;
  item_total numeric(10, 2) := 0;
  item_count integer := 0;
  generated_code text;
begin
  if nullif(btrim(p_shop_id), '') is null then
    raise exception 'Shop is required';
  end if;
  if not exists (select 1 from public.shops where id = p_shop_id and is_active) then
    raise exception 'Unknown or inactive shop';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item';
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_count := item_count + 1;
    if item_count > 100 then raise exception 'Too many order items'; end if;
    item_product_id := item->>'product_id';
    item_size := item->>'size';
    if item_product_id is null or item_size is null
      or jsonb_typeof(item->'quantity') is distinct from 'number' then
      raise exception 'Invalid order item';
    end if;
    if item ? 'notes' and jsonb_typeof(item->'notes') not in ('string', 'null') then
      raise exception 'Invalid order item notes';
    end if;
    item_notes := nullif(btrim(item->>'notes'), '');
    if item_notes is not null and char_length(item_notes) > 500 then
      raise exception 'Order item notes are too long';
    end if;
    if (item->>'quantity')::numeric <> trunc((item->>'quantity')::numeric) then
      raise exception 'Quantity must be an integer';
    end if;
    item_quantity := (item->>'quantity')::integer;
    if item_quantity < 1 or item_quantity > 50 then
      raise exception 'Invalid quantity';
    end if;

    item_addon_ids := coalesce(item->'addon_ids', '[]'::jsonb);
    if jsonb_typeof(item_addon_ids) <> 'array' or jsonb_array_length(item_addon_ids) > 20 then
      raise exception 'Invalid add-ons';
    end if;
    if exists (
      select 1 from jsonb_array_elements(item_addon_ids) as addon(value)
      where jsonb_typeof(addon.value) <> 'string'
    ) then
      raise exception 'Invalid add-ons';
    end if;
    select coalesce(
             jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'price', a.price) order by a.sort_order, a.id),
             '[]'::jsonb
           ),
           coalesce(sum(a.price), 0),
           count(*)::integer
      into item_addons, item_addons_total, matched_addons
      from public.menu_addons as a
     where a.shop_id = p_shop_id
       and a.is_active
       and a.id in (select jsonb_array_elements_text(item_addon_ids))
       and not exists (
         select 1 from public.menu_product_addons as pa
          where pa.shop_id = p_shop_id
            and pa.product_id = item_product_id
            and pa.addon_id = a.id
            and (not pa.allowed
                 or (pa.allowed_sizes is not null and not (item_size = any(pa.allowed_sizes))))
       );
    if matched_addons <> jsonb_array_length(item_addon_ids) then
      raise exception 'One or more selected add-ons are unavailable';
    end if;

    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where shop_id = p_shop_id
      and product_id = item_product_id
      and size = item_size
      and is_active
      and product_is_active;
    if not found then raise exception 'Invalid or inactive product or size'; end if;
    item_total := item_total + (catalog_row.unit_price + item_addons_total) * item_quantity;
  end loop;

  loop
    generated_code := 'CD-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    begin
      insert into public.orders (shop_id, display_code, status, total_amount)
      values (p_shop_id, generated_code, 'new', item_total)
      returning * into new_order;
      exit;
    exception when unique_violation then
    end;
  end loop;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_product_id := item->>'product_id';
    item_size := item->>'size';
    item_quantity := (item->>'quantity')::integer;
    item_notes := nullif(btrim(item->>'notes'), '');
    item_addon_ids := coalesce(item->'addon_ids', '[]'::jsonb);
    select coalesce(
             jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'price', a.price) order by a.sort_order, a.id),
             '[]'::jsonb
           ),
           coalesce(sum(a.price), 0)
      into item_addons, item_addons_total
      from public.menu_addons as a
     where a.shop_id = p_shop_id
       and a.is_active
       and a.id in (select jsonb_array_elements_text(item_addon_ids))
       and not exists (
         select 1 from public.menu_product_addons as pa
          where pa.shop_id = p_shop_id
            and pa.product_id = item_product_id
            and pa.addon_id = a.id
            and (not pa.allowed
                 or (pa.allowed_sizes is not null and not (item_size = any(pa.allowed_sizes))))
       );
    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where shop_id = p_shop_id
      and product_id = item_product_id
      and size = item_size
      and is_active
      and product_is_active;
    insert into public.order_items (
      order_id, product_id, product_name_snapshot, size, quantity,
      unit_price, subtotal, notes, addons, addons_total
    ) values (
      new_order.id, catalog_row.product_id, catalog_row.product_name, catalog_row.size,
      item_quantity, catalog_row.unit_price,
      (catalog_row.unit_price + item_addons_total) * item_quantity,
      item_notes, item_addons, item_addons_total
    );
  end loop;

  return jsonb_build_object(
    'id', new_order.id,
    'public_token', new_order.public_token,
    'display_code', new_order.display_code,
    'total_amount', new_order.total_amount,
    'created_at', new_order.created_at
  );
end;
$function$
