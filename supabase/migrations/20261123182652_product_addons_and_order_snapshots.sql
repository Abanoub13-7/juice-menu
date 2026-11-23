
create table if not exists public.menu_addons (
  id text primary key check (id ~ '^[a-z0-9_-]+$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  price numeric(10,2) not null check (price >= 0 and price <= 999999.99),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.menu_addons (id, name, price, is_active, sort_order)
values
  ('honey', 'إضافة عسل', 10, true, 10),
  ('smoothie', 'إضافة سموزي', 10, true, 20),
  ('cream', 'إضافة قشطة', 15, true, 30),
  ('nuts', 'إضافة مكسرات', 40, true, 40)
on conflict (id) do nothing;

alter table public.menu_addons enable row level security;
revoke all on table public.menu_addons from anon, authenticated;
grant all on table public.menu_addons to service_role;

alter table public.order_items
  add column if not exists addons jsonb not null default '[]'::jsonb,
  add column if not exists addons_total numeric(10,2) not null default 0;

alter table public.order_items
  drop constraint if exists subtotal_matches_line;
alter table public.order_items
  add constraint order_items_addons_array_check check (jsonb_typeof(addons) = 'array'),
  add constraint order_items_addons_total_check check (addons_total >= 0),
  add constraint subtotal_matches_line check (subtotal = quantity::numeric * (unit_price + addons_total));

create or replace function public.get_menu_addons()
returns table (id text, name text, price numeric, sort_order integer)
language sql
security definer
set search_path = ''
as $$
  select a.id, a.name, a.price, a.sort_order
  from public.menu_addons as a
  where a.is_active
  order by a.sort_order, a.name;
$$;

create or replace function public.get_menu_addons_admin()
returns table (id text, name text, price numeric, is_active boolean, sort_order integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return query
  select a.id, a.name, a.price, a.is_active, a.sort_order
  from public.menu_addons as a
  order by a.sort_order, a.name;
end;
$$;

create or replace function public.admin_update_menu_addon(
  p_id text,
  p_name text,
  p_price numeric,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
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
   where id = p_id;
  if not found then raise exception 'Add-on not found'; end if;
end;
$$;

create or replace function public.create_order(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'extensions'
as $function$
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
     where a.is_active
       and a.id in (select jsonb_array_elements_text(item_addon_ids));
    if matched_addons <> jsonb_array_length(item_addon_ids) then
      raise exception 'One or more selected add-ons are unavailable';
    end if;

    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where product_id = item_product_id
      and size = item_size
      and is_active
      and product_is_active;
    if not found then raise exception 'Invalid or inactive product or size'; end if;
    item_total := item_total + (catalog_row.unit_price + item_addons_total) * item_quantity;
  end loop;

  loop
    generated_code := 'CD-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    begin
      insert into public.orders (display_code, status, total_amount)
      values (generated_code, 'new', item_total)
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
     where a.is_active
       and a.id in (select jsonb_array_elements_text(item_addon_ids));
    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where product_id = item_product_id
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
$function$;

create or replace function public.get_order_by_token(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'id', o.id,
    'public_token', o.public_token,
    'display_code', o.display_code,
    'status', o.status,
    'total_amount', o.total_amount,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'items', coalesce(
      (select jsonb_agg(jsonb_build_object(
        'id', i.id, 'order_id', i.order_id, 'product_id', i.product_id,
        'product_name_snapshot', i.product_name_snapshot, 'size', i.size,
        'quantity', i.quantity, 'unit_price', i.unit_price, 'subtotal', i.subtotal,
        'notes', i.notes, 'addons', i.addons, 'addons_total', i.addons_total
      ) order by i.id) from public.order_items i where i.order_id = o.id),
      '[]'::jsonb
    )
  )
  into result
  from public.orders o
  where o.public_token = p_token
    and o.created_at >= now() - interval '24 hours';

  return result;
end;
$$;

revoke all on function public.get_menu_addons() from public;
revoke all on function public.get_menu_addons_admin() from public, anon, authenticated;
revoke all on function public.admin_update_menu_addon(text, text, numeric, boolean) from public, anon, authenticated;
revoke all on function public.create_order(jsonb) from public;
revoke all on function public.get_order_by_token(uuid) from public;
grant execute on function public.get_menu_addons() to anon, authenticated;
grant execute on function public.get_menu_addons_admin() to authenticated;
grant execute on function public.admin_update_menu_addon(text, text, numeric, boolean) to authenticated;
grant execute on function public.create_order(jsonb) to anon;
grant execute on function public.get_order_by_token(uuid) to anon, authenticated;
