-- HISTORICAL SNAPSHOT. Superseded on 2026-12-07 by supabase/schema.sql, which is now
-- taken from production directly. This file is the 2026-10-25 replay of the migrations;
-- keep it only as a record of the schema at that date.
--
-- =============================================================================
-- Juice Menu / City Drink Alharam — FINAL SCHEMA REFERENCE (public schema)
-- =============================================================================
-- Status: REFERENCE SNAPSHOT. NOT a migration and NOT for production.
--
--  * It is the schema-only pg_dump of an isolated PostgreSQL built by replaying
--    the 16 files in supabase/migrations/ in order, on 2026-10-25. It was
--    checked against production project `juice-menu` (bkzpmislllnjuxlgtbod):
--    all 21 function bodies and their EXECUTE grants, 34 columns, 17 constraints,
--    10 indexes, 3 triggers, 2 RLS policies and the Realtime table matched.
--  * To create a NEW database from scratch use the migrations (supabase db reset
--    locally, or `supabase db push` to a new empty project) — they also load the
--    catalog data and keep the migration history. Do NOT run this file, or
--    catalog.sql, against the existing production database.
--  * Roles anon/authenticated/service_role, the auth schema, the `extensions`
--    schema and the supabase_realtime publication come from Supabase itself.
--  * Generated with pg_dump 18 (PGlite) against a Postgres 18 engine; production
--    runs Postgres 17. Syntax is compatible, but treat it as documentation.
--  * Known, intentionally unchanged behaviour (see supabase/proposed/): any
--    authenticated user can read all orders and call advance_order_status.
-- =============================================================================

--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

-- (schema "public" already exists on Supabase)


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: menu_catalog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_catalog (
    product_id text NOT NULL,
    product_name text NOT NULL,
    size text NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    ingredients text,
    category_id text NOT NULL,
    category_name text NOT NULL,
    subcategory_id text,
    subcategory_name text,
    product_sort_order integer NOT NULL,
    size_sort_order integer NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    product_is_active boolean DEFAULT true NOT NULL,
    CONSTRAINT menu_catalog_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: admin_add_size(text, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric) RETURNS public.menu_catalog
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare added public.menu_catalog; next_order integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  if nullif(trim(p_size), '') is null then raise exception 'Size is required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  if exists (select 1 from public.menu_catalog where product_id = trim(p_product_id) and size = trim(p_size)) then raise exception 'Duplicate product and size'; end if;
  select coalesce(max(size_sort_order), 0) + 1 into next_order from public.menu_catalog where product_id = trim(p_product_id);
  insert into public.menu_catalog (product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
  select product_id, product_name, trim(p_size), p_unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, next_order, true, product_is_active from public.menu_catalog where product_id = trim(p_product_id) limit 1 returning * into added;
  return added;
end;
$$;


--
-- Name: admin_create_product(text, text, text, text, jsonb, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text) RETURNS SETOF public.menu_catalog
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $_$
declare item jsonb; item_size text; item_price numeric; item_order integer := 0; product_order integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product ID, name, and category are required'; end if;
  if exists (select 1 from public.menu_catalog where product_id = trim(p_product_id)) then raise exception 'Product ID already exists'; end if;
  if p_sizes is null or jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) = 0 then raise exception 'At least one size is required'; end if;
    if jsonb_typeof(p_sizes) <> 'array' then raise exception 'Malformed sizes JSON'; end if;
  select coalesce(max(product_sort_order), 0) + 1 into product_order from public.menu_catalog;
  for item in select value from jsonb_array_elements(p_sizes) loop
    item_order := item_order + 1;
    if jsonb_typeof(item) <> 'object' or nullif(trim(item->>'size'), '') is null then raise exception 'Invalid size'; end if;
    if item->>'price' is null or item->>'price' !~ '^[0-9]+(\.[0-9]{1,2})?$' then raise exception 'Invalid price'; end if;
    item_size := trim(item->>'size'); item_price := (item->>'price')::numeric;
    if item_price <= 0 or item_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
    if (select count(*) from jsonb_array_elements(p_sizes) other where trim(other->>'size') = item_size) > 1 then raise exception 'Duplicate product and size'; end if;
    insert into public.menu_catalog (product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
    values (trim(p_product_id), trim(p_product_name), item_size, item_price, nullif(trim(coalesce(p_ingredients, '')), ''), trim(p_category_id), trim(p_category_name), nullif(trim(coalesce(p_subcategory_id, '')), ''), nullif(trim(coalesce(p_subcategory_name, '')), ''), product_order, item_order, true, true);
  end loop;
  return query select * from public.menu_catalog where product_id = trim(p_product_id) order by size_sort_order;
end;
$_$;


--
-- Name: admin_delete_completed_orders(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_delete_completed_orders() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$ declare removed integer; begin perform public.assert_admin(); delete from public.orders where status='completed'; get diagnostics removed=row_count; return removed; end; $$;


--
-- Name: admin_delete_menu_category(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_delete_menu_category(p_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
begin perform public.assert_admin(); if exists(select 1 from public.menu_catalog where category_id=trim(p_id)) then raise exception 'Category has products'; end if; delete from public.menu_categories where id=trim(p_id); if not found then raise exception 'Category not found'; end if; end; $$;


--
-- Name: admin_move_menu_category(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_move_menu_category(p_id text, p_direction integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare a public.menu_categories; b public.menu_categories; begin perform public.assert_admin(); select * into a from public.menu_categories where id=trim(p_id); if not found then raise exception 'Category not found'; end if; if p_direction<0 then select * into b from public.menu_categories where sort_order<a.sort_order order by sort_order desc,id desc limit 1; else select * into b from public.menu_categories where sort_order>a.sort_order order by sort_order,id limit 1; end if; if found then update public.menu_categories set sort_order=-1 where id=a.id; update public.menu_categories set sort_order=a.sort_order where id=b.id; update public.menu_categories set sort_order=b.sort_order where id=a.id; end if; end; $$;


--
-- Name: admin_set_product_active(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_set_product_active(p_product_id text, p_is_active boolean) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare changed integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  update public.menu_catalog set product_is_active = p_is_active where product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  return changed;
end;
$$;


--
-- Name: admin_set_size_active(text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean) RETURNS public.menu_catalog
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare changed public.menu_catalog;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  update public.menu_catalog set is_active = p_is_active where product_id = trim(p_product_id) and size = trim(p_size) returning * into changed;
  if not found then raise exception 'Product or size not found'; end if;
  return changed;
end;
$$;


--
-- Name: admin_update_product(text, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare changed integer;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product name and category are required'; end if;
  update public.menu_catalog set product_name = trim(p_product_name), category_id = trim(p_category_id), category_name = trim(p_category_name), ingredients = nullif(trim(coalesce(p_ingredients, '')), ''), subcategory_id = nullif(trim(coalesce(p_subcategory_id, '')), ''), subcategory_name = nullif(trim(coalesce(p_subcategory_name, '')), '') where product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  if changed = 0 then raise exception 'Product not found'; end if;
  return changed;
end;
$$;


--
-- Name: menu_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_categories (
    id text NOT NULL,
    name text NOT NULL,
    image_url text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    CONSTRAINT menu_categories_id_check CHECK ((id ~ '^[a-z0-9-]+$'::text)),
    CONSTRAINT menu_categories_name_check CHECK ((char_length(TRIM(BOTH FROM name)) > 0))
);


--
-- Name: admin_upsert_menu_category(text, text, text, integer, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_upsert_menu_category(p_id text, p_name text, p_image_url text DEFAULT NULL::text, p_sort_order integer DEFAULT NULL::integer, p_is_active boolean DEFAULT true) RETURNS public.menu_categories
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$ declare result public.menu_categories; begin
  perform public.assert_admin();
  if nullif(trim(p_id),'') is null or trim(p_id) !~ '^[a-z0-9-]+$' or nullif(trim(p_name),'') is null then raise exception 'Invalid category'; end if;
  insert into public.menu_categories (id,name,image_url,sort_order,is_active) values (trim(p_id),trim(p_name),nullif(trim(coalesce(p_image_url,'')),''),coalesce(p_sort_order,(select coalesce(max(sort_order),0)+1 from public.menu_categories)),p_is_active)
  on conflict (id) do update set name=excluded.name,image_url=excluded.image_url,sort_order=excluded.sort_order,is_active=excluded.is_active returning * into result;
  return result;
end; $_$;


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    public_token uuid DEFAULT gen_random_uuid() NOT NULL,
    display_code text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    total_amount numeric(10,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['new'::text, 'preparing'::text, 'ready'::text, 'completed'::text]))),
    CONSTRAINT orders_total_amount_check CHECK ((total_amount >= (0)::numeric))
);


--
-- Name: advance_order_status(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.advance_order_status(p_order_id uuid, p_new_status text) RETURNS public.orders
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare
  changed public.orders;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.orders
  set status = p_new_status, updated_at = now()
  where id = p_order_id;
  if not found then raise exception 'Order not found'; end if;
  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$$;


--
-- Name: assert_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assert_admin() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then raise exception 'Admin role required'; end if;
end;
$$;


--
-- Name: create_order(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_order(p_items jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare
  item jsonb;
  catalog_row record;
  new_order public.orders;
  item_quantity integer;
  item_size text;
  item_product_id text;
  item_notes text;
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
    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where product_id = item_product_id
      and size = item_size
      and is_active
      and product_is_active;
    if not found then raise exception 'Invalid or inactive product or size'; end if;
    item_total := item_total + catalog_row.unit_price * item_quantity;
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
    select product_id, product_name, size, unit_price into catalog_row
    from public.menu_catalog
    where product_id = item_product_id
      and size = item_size
      and is_active
      and product_is_active;
    insert into public.order_items (
      order_id, product_id, product_name_snapshot, size, quantity, unit_price, subtotal, notes
    ) values (
      new_order.id, catalog_row.product_id, catalog_row.product_name, catalog_row.size,
      item_quantity, catalog_row.unit_price, catalog_row.unit_price * item_quantity, item_notes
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
$$;


--
-- Name: enforce_status_progression(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_status_progression() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  seq text[] := array['new', 'preparing', 'ready', 'completed'];
  old_idx int;
  new_idx int;
begin
  if old.status = new.status then
    return new;
  end if;
  old_idx := array_position(seq, old.status);
  new_idx := array_position(seq, new.status);
  if new_idx is null or new_idx <> old_idx + 1 then
    raise exception 'Invalid status transition: % -> %', old.status, new.status;
  end if;
  return new;
end;
$$;


--
-- Name: get_menu_catalog(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_menu_catalog() RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  where c.is_active and c.product_is_active
  order by c.product_sort_order, c.size_sort_order;
$$;


--
-- Name: get_menu_catalog_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_menu_catalog_admin() RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
begin
  perform public.assert_admin();
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  order by c.product_sort_order, c.size_sort_order;
end;
$$;


--
-- Name: get_menu_categories(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_menu_categories() RETURNS TABLE(id text, name text, image_url text, sort_order integer)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$ select id, name, image_url, sort_order from public.menu_categories where is_active order by sort_order, name; $$;


--
-- Name: get_menu_categories_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_menu_categories_admin() RETURNS TABLE(id text, name text, image_url text, sort_order integer, is_active boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$ begin perform public.assert_admin(); return query select c.id,c.name,c.image_url,c.sort_order,c.is_active from public.menu_categories c order by c.sort_order,c.name; end; $$;


--
-- Name: get_order_by_token(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_order_by_token(p_token uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
        'notes', i.notes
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


--
-- Name: recalc_order_total(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.recalc_order_total() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  affected_order_id uuid := coalesce(new.order_id, old.order_id);
begin
  update public.orders
  set total_amount = coalesce(
    (select sum(subtotal) from public.order_items where order_id = affected_order_id),
    0
  )
  where id = affected_order_id;
  return null;
end;
$$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: update_catalog_price(text, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric) RETURNS public.menu_catalog
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'extensions'
    AS $$
declare updated_row public.menu_catalog;
begin
  perform public.assert_admin();
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  update public.menu_catalog set unit_price = p_unit_price where product_id = trim(p_product_id) and size = trim(p_size) returning * into updated_row;
  if not found then raise exception 'Product or size not found'; end if;
  return updated_row;
end;
$$;


--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    product_id text NOT NULL,
    product_name_snapshot text NOT NULL,
    size text NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    subtotal numeric(10,2) NOT NULL,
    notes text,
    CONSTRAINT order_items_notes_length_check CHECK (((notes IS NULL) OR (char_length(notes) <= 500))),
    CONSTRAINT order_items_quantity_check CHECK (((quantity > 0) AND (quantity <= 50))),
    CONSTRAINT order_items_subtotal_check CHECK ((subtotal >= (0)::numeric)),
    CONSTRAINT order_items_unit_price_check CHECK ((unit_price >= (0)::numeric)),
    CONSTRAINT subtotal_matches_line CHECK ((subtotal = ((quantity)::numeric * unit_price)))
);


--
-- Name: menu_catalog menu_catalog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_catalog
    ADD CONSTRAINT menu_catalog_pkey PRIMARY KEY (product_id, size);


--
-- Name: menu_categories menu_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_categories
    ADD CONSTRAINT menu_categories_pkey PRIMARY KEY (id);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);


--
-- Name: orders orders_display_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_display_code_key UNIQUE (display_code);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: orders orders_public_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_public_token_key UNIQUE (public_token);


--
-- Name: idx_menu_catalog_active_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_catalog_active_order ON public.menu_catalog USING btree (product_sort_order, size_sort_order) WHERE (is_active AND product_is_active);


--
-- Name: idx_order_items_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_order_items_order_id ON public.order_items USING btree (order_id);


--
-- Name: idx_orders_public_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_public_token ON public.orders USING btree (public_token);


--
-- Name: idx_orders_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_status_created ON public.orders USING btree (status, created_at DESC);


--
-- Name: order_items trg_order_items_recalc_total; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_order_items_recalc_total AFTER INSERT OR DELETE OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.recalc_order_total();


--
-- Name: orders trg_orders_status_progression; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_orders_status_progression BEFORE UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.enforce_status_progression();


--
-- Name: orders trg_orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: order_items authenticated can read order items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "authenticated can read order items" ON public.order_items FOR SELECT TO authenticated USING (true);


--
-- Name: orders authenticated can read orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "authenticated can read orders" ON public.orders FOR SELECT TO authenticated USING (true);


--
-- Name: menu_catalog; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_catalog ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: order_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: TABLE menu_catalog; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_catalog TO service_role;


--
-- Name: FUNCTION admin_add_size(p_product_id text, p_size text, p_unit_price numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric) TO service_role;
GRANT ALL ON FUNCTION public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric) TO authenticated;


--
-- Name: FUNCTION admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text) TO service_role;
GRANT ALL ON FUNCTION public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text) TO authenticated;


--
-- Name: FUNCTION admin_delete_completed_orders(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_delete_completed_orders() FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_delete_completed_orders() TO authenticated;
GRANT ALL ON FUNCTION public.admin_delete_completed_orders() TO service_role;


--
-- Name: FUNCTION admin_delete_menu_category(p_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_delete_menu_category(p_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_delete_menu_category(p_id text) TO authenticated;
GRANT ALL ON FUNCTION public.admin_delete_menu_category(p_id text) TO service_role;


--
-- Name: FUNCTION admin_move_menu_category(p_id text, p_direction integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_move_menu_category(p_id text, p_direction integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_move_menu_category(p_id text, p_direction integer) TO authenticated;
GRANT ALL ON FUNCTION public.admin_move_menu_category(p_id text, p_direction integer) TO service_role;


--
-- Name: FUNCTION admin_set_product_active(p_product_id text, p_is_active boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_set_product_active(p_product_id text, p_is_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_set_product_active(p_product_id text, p_is_active boolean) TO service_role;
GRANT ALL ON FUNCTION public.admin_set_product_active(p_product_id text, p_is_active boolean) TO authenticated;


--
-- Name: FUNCTION admin_set_size_active(p_product_id text, p_size text, p_is_active boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean) TO service_role;
GRANT ALL ON FUNCTION public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean) TO authenticated;


--
-- Name: FUNCTION admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text, p_subcategory_id text, p_subcategory_name text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text, p_subcategory_id text, p_subcategory_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text, p_subcategory_id text, p_subcategory_name text) TO service_role;
GRANT ALL ON FUNCTION public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text, p_subcategory_id text, p_subcategory_name text) TO authenticated;


--
-- Name: TABLE menu_categories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_categories TO service_role;


--
-- Name: FUNCTION admin_upsert_menu_category(p_id text, p_name text, p_image_url text, p_sort_order integer, p_is_active boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.admin_upsert_menu_category(p_id text, p_name text, p_image_url text, p_sort_order integer, p_is_active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.admin_upsert_menu_category(p_id text, p_name text, p_image_url text, p_sort_order integer, p_is_active boolean) TO authenticated;
GRANT ALL ON FUNCTION public.admin_upsert_menu_category(p_id text, p_name text, p_image_url text, p_sort_order integer, p_is_active boolean) TO service_role;


--
-- Name: TABLE orders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.orders TO service_role;
GRANT SELECT ON TABLE public.orders TO authenticated;


--
-- Name: FUNCTION advance_order_status(p_order_id uuid, p_new_status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.advance_order_status(p_order_id uuid, p_new_status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.advance_order_status(p_order_id uuid, p_new_status text) TO authenticated;
GRANT ALL ON FUNCTION public.advance_order_status(p_order_id uuid, p_new_status text) TO service_role;


--
-- Name: FUNCTION assert_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assert_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.assert_admin() TO service_role;


--
-- Name: FUNCTION create_order(p_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_order(p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_order(p_items jsonb) TO service_role;
GRANT ALL ON FUNCTION public.create_order(p_items jsonb) TO anon;


--
-- Name: FUNCTION enforce_status_progression(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_status_progression() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_status_progression() TO anon;
GRANT ALL ON FUNCTION public.enforce_status_progression() TO authenticated;
GRANT ALL ON FUNCTION public.enforce_status_progression() TO service_role;


--
-- Name: FUNCTION get_menu_catalog(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_menu_catalog() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_menu_catalog() TO service_role;
GRANT ALL ON FUNCTION public.get_menu_catalog() TO anon;
GRANT ALL ON FUNCTION public.get_menu_catalog() TO authenticated;


--
-- Name: FUNCTION get_menu_catalog_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_menu_catalog_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_menu_catalog_admin() TO service_role;
GRANT ALL ON FUNCTION public.get_menu_catalog_admin() TO authenticated;


--
-- Name: FUNCTION get_menu_categories(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_menu_categories() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_menu_categories() TO anon;
GRANT ALL ON FUNCTION public.get_menu_categories() TO authenticated;
GRANT ALL ON FUNCTION public.get_menu_categories() TO service_role;


--
-- Name: FUNCTION get_menu_categories_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_menu_categories_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_menu_categories_admin() TO authenticated;
GRANT ALL ON FUNCTION public.get_menu_categories_admin() TO service_role;


--
-- Name: FUNCTION get_order_by_token(p_token uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_order_by_token(p_token uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_order_by_token(p_token uuid) TO anon;
GRANT ALL ON FUNCTION public.get_order_by_token(p_token uuid) TO authenticated;
GRANT ALL ON FUNCTION public.get_order_by_token(p_token uuid) TO service_role;


--
-- Name: FUNCTION recalc_order_total(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.recalc_order_total() FROM PUBLIC;
GRANT ALL ON FUNCTION public.recalc_order_total() TO anon;
GRANT ALL ON FUNCTION public.recalc_order_total() TO authenticated;
GRANT ALL ON FUNCTION public.recalc_order_total() TO service_role;


--
-- Name: FUNCTION set_updated_at(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_updated_at() TO anon;
GRANT ALL ON FUNCTION public.set_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.set_updated_at() TO service_role;


--
-- Name: FUNCTION update_catalog_price(p_product_id text, p_size text, p_unit_price numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric) TO service_role;
GRANT ALL ON FUNCTION public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric) TO authenticated;


--
-- Name: TABLE order_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.order_items TO service_role;
GRANT SELECT ON TABLE public.order_items TO authenticated;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--


