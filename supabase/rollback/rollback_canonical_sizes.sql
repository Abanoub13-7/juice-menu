-- Rollback for canonical_sizes.sql
drop function if exists public.canonical_size(text);

-- restore the label-based versions:
-- Two switches on top of the per-product add-on rules:
--   * one shop-wide list of sizes that never get add-ons (his jugs / large sizes),
--   * one "this product has no add-ons at all" flag per product.
-- Resolution for any (product, add-on, size): the product's own rows first, then the
-- shop-wide blocked sizes, then the add-on is offered. The product switch wins over both.
-- Additive: no existing row changes value, the column starts empty and the table empty,
-- so nothing on the live menu moves until he flips something.

alter table public.shops
  add column if not exists addon_blocked_sizes text[] not null default '{}'::text[];

create table if not exists public.menu_product_addons_off (
  shop_id    text not null references public.shops(id) on delete cascade,
  product_id text not null,
  updated_at timestamptz not null default now(),
  primary key (shop_id, product_id)
);

alter table public.menu_product_addons_off enable row level security;
revoke all on public.menu_product_addons_off from anon, authenticated;

create or replace function public.admin_set_addon_blocked_sizes(p_sizes text[], p_shop_id text default 'alharam')
returns text[]
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
declare v_sizes text[]; v_shop_sizes text[];
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  select array_agg(distinct size) into v_shop_sizes
    from public.menu_catalog where shop_id = p_shop_id;
  v_sizes := coalesce(p_sizes, array[]::text[]);
  if exists (
    select 1 from unnest(v_sizes) as t(size)
     where not (t.size = any(coalesce(v_shop_sizes, array[]::text[])))
  ) then
    raise exception 'Unknown size';
  end if;
  update public.shops
     set addon_blocked_sizes = coalesce((select array_agg(distinct t.size order by t.size) from unnest(v_sizes) as t(size)), array[]::text[]),
         updated_at = now()
   where id = p_shop_id;
  if not found then raise exception 'Shop not found'; end if;
  return (select addon_blocked_sizes from public.shops where id = p_shop_id);
end;
$$;

create or replace function public.get_addon_settings_admin(p_shop_id text default 'alharam')
returns jsonb
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
declare v_blocked text[]; v_off text[];
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  select addon_blocked_sizes into v_blocked from public.shops where id = p_shop_id;
  select coalesce(array_agg(product_id order by product_id), array[]::text[]) into v_off
    from public.menu_product_addons_off where shop_id = p_shop_id;
  return jsonb_build_object(
    'blocked_sizes', to_jsonb(coalesce(v_blocked, array[]::text[])),
    'products_off', to_jsonb(v_off)
  );
end;
$$;

create or replace function public.admin_set_product_addons_off(
  p_product_id text,
  p_off boolean,
  p_shop_id text default 'alharam'
) returns boolean
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
declare v_product text := btrim(p_product_id);
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(v_product, '') is null then raise exception 'Product is required'; end if;
  if not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = v_product) then
    raise exception 'Product not found';
  end if;
  if coalesce(p_off, false) then
    insert into public.menu_product_addons_off (shop_id, product_id)
    values (p_shop_id, v_product)
    on conflict (shop_id, product_id) do update set updated_at = now();
  else
    delete from public.menu_product_addons_off where shop_id = p_shop_id and product_id = v_product;
  end if;
  return coalesce(p_off, false);
end;
$$;

-- One read for the visitor menu: the shop-wide rule, the products switched off, and the
-- per-product rows he changed. A product with no row and no switch follows the shop rule.
drop function if exists public.get_menu_product_addons(text);

create or replace function public.get_menu_addon_rules(p_slug text)
returns jsonb
language sql security definer set search_path to 'pg_catalog', 'public' stable
as $$
  select jsonb_build_object(
    'blocked_sizes', to_jsonb(coalesce(s.addon_blocked_sizes, array[]::text[])),
    'products_off', coalesce((
      select jsonb_agg(o.product_id order by o.product_id)
        from public.menu_product_addons_off as o
       where o.shop_id = s.id
    ), '[]'::jsonb),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_id', pa.product_id,
               'addon_id', pa.addon_id,
               'allowed', pa.allowed,
               'allowed_sizes', to_jsonb(pa.allowed_sizes)
             ) order by pa.product_id, pa.addon_id)
        from public.menu_product_addons as pa
       where pa.shop_id = s.id
    ), '[]'::jsonb)
  )
  from public.shops as s
  where s.id = p_slug;
$$;

grant execute on function public.get_menu_addon_rules(text) to anon, authenticated;

-- create_order: also refuse add-ons on a switched-off product or a shop-blocked size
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
       )
       and not exists (
         select 1 from public.menu_product_addons_off as off
          where off.shop_id = p_shop_id and off.product_id = item_product_id
       )
       and not (item_size = any(coalesce(
         (select sh.addon_blocked_sizes from public.shops as sh where sh.id = p_shop_id),
         array[]::text[]
       )));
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
       )
       and not exists (
         select 1 from public.menu_product_addons_off as off
          where off.shop_id = p_shop_id and off.product_id = item_product_id
       )
       and not (item_size = any(coalesce(
         (select sh.addon_blocked_sizes from public.shops as sh where sh.id = p_shop_id),
         array[]::text[]
       )));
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
