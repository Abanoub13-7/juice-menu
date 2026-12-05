-- One canonical size per label, so a rule and an order are about the size, not the spelling.
-- ص = L, ك = J, «السعر» is not a size at all (a single-price product carries it instead).
-- No product carries both spellings of the same size (checked), so nothing is ambiguous.

create or replace function public.canonical_size(p_label text)
returns text
language sql immutable
as $$
  select case btrim(coalesce(p_label, ''))
           when '' then null
           when 'السعر' then null
           when 'ص' then 'L'
           when 'ك' then 'J'
           else btrim(p_label)
         end;
$$;

-- Existing stored rule values were raw labels; canonicalise them once.
update public.shops
   set addon_blocked_sizes = coalesce((
         select array_agg(distinct public.canonical_size(x) order by public.canonical_size(x))
           from unnest(addon_blocked_sizes) as x
          where public.canonical_size(x) is not null
       ), array[]::text[])
 where addon_blocked_sizes <> '{}'::text[];

update public.menu_product_addons
   set allowed_sizes = (
         select array_agg(distinct public.canonical_size(x) order by public.canonical_size(x))
           from unnest(allowed_sizes) as x
          where public.canonical_size(x) is not null
       )
 where allowed_sizes is not null;

update public.menu_product_addons
   set allowed = false, allowed_sizes = null
 where allowed and allowed_sizes is not null and cardinality(allowed_sizes) = 0;

create or replace function public.admin_set_addon_blocked_sizes(p_sizes text[], p_shop_id text default 'alharam')
returns text[]
language plpgsql security definer set search_path to 'pg_catalog', 'public'
as $$
declare v_sizes text[]; v_shop_sizes text[];
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  select coalesce(array(select distinct public.canonical_size(size)
                          from public.menu_catalog
                         where shop_id = p_shop_id and public.canonical_size(size) is not null), array[]::text[])
    into v_shop_sizes;
  v_sizes := coalesce(p_sizes, array[]::text[]);
  if exists (
    select 1 from unnest(v_sizes) as t(size)
     where public.canonical_size(t.size) is null
        or not (public.canonical_size(t.size) = any(v_shop_sizes))
  ) then
    raise exception 'Unknown size';
  end if;
  update public.shops
     set addon_blocked_sizes = coalesce((
           select array_agg(distinct public.canonical_size(t.size) order by public.canonical_size(t.size))
             from unnest(v_sizes) as t(size)
         ), array[]::text[]),
         updated_at = now()
   where id = p_shop_id;
  if not found then raise exception 'Shop not found'; end if;
  return (select addon_blocked_sizes from public.shops where id = p_shop_id);
end;
$$;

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
  if not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = v_product) then
    raise exception 'Product not found';
  end if;
  -- Canonical sizes this product actually has. A single-price product has none.
  select coalesce(array(select distinct public.canonical_size(size)
                          from public.menu_catalog
                         where shop_id = p_shop_id and product_id = v_product
                           and public.canonical_size(size) is not null), array[]::text[])
    into v_sizes;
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
       where public.canonical_size(e.v #>> '{}') is null
          or not (public.canonical_size(e.v #>> '{}') = any(v_sizes))
    ) then
      raise exception 'Unknown size for add-on';
    end if;
    if jsonb_array_length(v_list) = 0 then
      insert into public.menu_product_addons (shop_id, product_id, addon_id, allowed, allowed_sizes)
      values (p_shop_id, v_product, v_key, false, null);
      v_rows := v_rows + 1;
    elsif cardinality(v_sizes) > 0 and jsonb_array_length(v_list) < cardinality(v_sizes) then
      insert into public.menu_product_addons (shop_id, product_id, addon_id, allowed, allowed_sizes)
      values (p_shop_id, v_product, v_key, true,
              array(select distinct public.canonical_size(e.v #>> '{}')
                      from jsonb_array_elements(v_list) as e(v)
                     order by public.canonical_size(e.v #>> '{}')));
      v_rows := v_rows + 1;
    end if;
  end loop;
  return v_rows;
end;
$$;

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

-- create_order: compare canonical sizes and resolve the size canonically on lookup,
-- so a tab opened before the rename still orders the right size.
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
                 or (pa.allowed_sizes is not null
                     and not (public.canonical_size(item_size) = any(pa.allowed_sizes))))
       )
       and not exists (
         select 1 from public.menu_product_addons_off as off
          where off.shop_id = p_shop_id and off.product_id = item_product_id
       )
       and not (public.canonical_size(item_size) = any(coalesce(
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
      and size = coalesce(public.canonical_size(item_size), item_size)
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
                 or (pa.allowed_sizes is not null
                     and not (public.canonical_size(item_size) = any(pa.allowed_sizes))))
       )
       and not exists (
         select 1 from public.menu_product_addons_off as off
          where off.shop_id = p_shop_id and off.product_id = item_product_id
       )
       and not (public.canonical_size(item_size) = any(coalesce(
         (select sh.addon_blocked_sizes from public.shops as sh where sh.id = p_shop_id),
         array[]::text[]
       )));
    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where shop_id = p_shop_id
      and product_id = item_product_id
      and size = coalesce(public.canonical_size(item_size), item_size)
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
