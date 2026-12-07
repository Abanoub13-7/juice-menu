-- juice-menu database structure
-- taken 2026-12-07T16:09:53.205Z from the production project
-- restore: psql "$DATABASE_URL" -f schema.sql

-- extensions
create extension if not exists "pg_cron" with schema pg_catalog;
create extension if not exists "pg_net" with schema public;
create extension if not exists "pg_stat_statements" with schema extensions;
create extension if not exists "pgcrypto" with schema extensions;
create extension if not exists "supabase_vault" with schema vault;
create extension if not exists "uuid-ossp" with schema extensions;

-- sequences
create sequence if not exists public."order_driver_events_id_seq" as bigint increment by 1 minvalue 1 maxvalue 9223372036854775807 start with 1;
select setval('public."order_driver_events_id_seq"', 17, true);
create sequence if not exists public."shop_subscription_events_id_seq" as bigint increment by 1 minvalue 1 maxvalue 9223372036854775807 start with 1;
select setval('public."shop_subscription_events_id_seq"', 19, true);

-- tables
create table if not exists public."menu_addons" (
  "id" text not null,
  "name" text not null,
  "price" numeric(10,2) not null,
  "is_active" boolean default true not null,
  "sort_order" integer default 0 not null,
  "updated_at" timestamptz default now() not null,
  "shop_id" text not null,
  "name_en" text,
  "en_reviewed" boolean default false not null
);
create table if not exists public."menu_catalog" (
  "product_id" text not null,
  "product_name" text not null,
  "size" text not null,
  "unit_price" numeric(10,2) not null,
  "ingredients" text,
  "category_id" text not null,
  "category_name" text not null,
  "subcategory_id" text,
  "subcategory_name" text,
  "product_sort_order" integer not null,
  "size_sort_order" integer not null,
  "is_active" boolean default true not null,
  "product_is_active" boolean default true not null,
  "seasonal_price" boolean default false not null,
  "shop_id" text not null,
  "product_name_en" text,
  "ingredients_en" text,
  "category_name_en" text,
  "subcategory_name_en" text,
  "en_reviewed" boolean default false not null
);
create table if not exists public."menu_categories" (
  "id" text not null,
  "name" text not null,
  "image_url" text,
  "sort_order" integer default 0 not null,
  "is_active" boolean default true not null,
  "shop_id" text not null,
  "name_en" text,
  "en_reviewed" boolean default false not null
);
create table if not exists public."menu_product_addons" (
  "shop_id" text not null,
  "product_id" text not null,
  "addon_id" text not null,
  "allowed" boolean default true not null,
  "updated_at" timestamptz default now() not null,
  "allowed_sizes" text[]
);
create table if not exists public."menu_product_addons_off" (
  "shop_id" text not null,
  "product_id" text not null,
  "updated_at" timestamptz default now() not null
);
create table if not exists public."menu_size_labels" (
  "label_ar" text not null,
  "label_en" text not null,
  "updated_at" timestamptz default now() not null
);
create table if not exists public."menu_size_rename_log" (
  "shop_id" text not null,
  "product_id" text not null,
  "old_label" text not null,
  "new_label" text not null,
  "renamed_at" timestamptz default now() not null
);
create table if not exists public."order_driver_events" (
  "id" bigint default nextval('order_driver_events_id_seq'::regclass) not null,
  "order_id" uuid not null,
  "link_id" uuid,
  "kind" text not null,
  "at" timestamptz default now() not null,
  "actor" text default 'driver'::text not null
);
create table if not exists public."order_driver_links" (
  "id" uuid default gen_random_uuid() not null,
  "order_id" uuid not null,
  "shop_id" text not null,
  "token_hash" text not null,
  "created_at" timestamptz default now() not null,
  "created_by" uuid,
  "expires_at" timestamptz not null,
  "revoked_at" timestamptz,
  "revoked_by" uuid,
  "first_opened_at" timestamptz,
  "closed_at" timestamptz
);
create table if not exists public."order_driver_throttle" (
  "token_hash" text not null,
  "window_start" timestamptz default now() not null,
  "attempts" integer default 0 not null
);
create table if not exists public."order_items" (
  "id" uuid default gen_random_uuid() not null,
  "order_id" uuid not null,
  "product_id" text not null,
  "product_name_snapshot" text not null,
  "size" text not null,
  "quantity" integer not null,
  "unit_price" numeric(10,2) not null,
  "subtotal" numeric(10,2) not null,
  "notes" text,
  "addons" jsonb default '[]'::jsonb not null,
  "addons_total" numeric(10,2) default 0 not null
);
create table if not exists public."order_status_events" (
  "id" uuid default gen_random_uuid() not null,
  "order_id" uuid not null,
  "shop_id" text not null,
  "from_status" text,
  "to_status" text not null,
  "actor_user_id" uuid,
  "at" timestamptz default now() not null
);
create table if not exists public."orders" (
  "id" uuid default gen_random_uuid() not null,
  "public_token" uuid default gen_random_uuid() not null,
  "display_code" text not null,
  "status" text default 'new'::text not null,
  "total_amount" numeric(10,2) not null,
  "created_at" timestamptz default now() not null,
  "updated_at" timestamptz default now() not null,
  "shop_id" text not null,
  "table_session_id" uuid,
  "table_number" integer,
  "channel" text,
  "customer_name" text,
  "customer_phone" text,
  "customer_address" text,
  "delivery_area" text,
  "delivery_fee" numeric(10,2) default 0 not null,
  "payment_method" text,
  "delivery_confirmed" boolean default true not null,
  "customer_location" jsonb,
  "delivery_distance_km" numeric(6,2),
  "requested_for" timestamptz,
  "cancel_reason" text,
  "cancelled_at" timestamptz,
  "reviewed_at" timestamptz,
  "delivered_at" timestamptz
);
create table if not exists public."platform_admins" (
  "user_id" uuid not null,
  "note" text,
  "added_at" timestamptz default now() not null
);
create table if not exists public."push_config" (
  "id" boolean default true not null,
  "webhook_secret" text not null,
  "vapid_public_key" text not null,
  "vapid_private_key" text not null,
  "site_url" text not null
);
create table if not exists public."push_deliveries" (
  "order_id" uuid not null,
  "claimed_at" timestamptz default now() not null
);
create table if not exists public."push_subscriptions" (
  "id" uuid default gen_random_uuid() not null,
  "endpoint" text not null,
  "p256dh" text not null,
  "auth" text not null,
  "shop_id" text not null,
  "user_id" uuid not null,
  "created_at" timestamptz default now() not null,
  "last_seen" timestamptz default now() not null,
  "user_agent" text
);
create table if not exists public."shop_members" (
  "shop_id" text not null,
  "user_id" uuid not null,
  "role" text not null,
  "created_at" timestamptz default now() not null
);
create table if not exists public."shop_subscription_events" (
  "id" bigint default nextval('shop_subscription_events_id_seq'::regclass) not null,
  "shop_id" text not null,
  "status" text not null,
  "previous_status" text,
  "note" text,
  "changed_by" uuid,
  "changed_by_email" text,
  "changed_at" timestamptz default now() not null,
  "reason" text,
  "due_on" date
);
create table if not exists public."shop_tables" (
  "shop_id" text not null,
  "table_number" integer not null,
  "created_at" timestamptz default now() not null,
  "access_token" uuid default gen_random_uuid() not null
);
create table if not exists public."shops" (
  "id" text not null,
  "name_ar" text not null,
  "name_en" text,
  "description" text,
  "phone" text,
  "whatsapp" text,
  "address" text,
  "map_url" text,
  "latitude" numeric(9,6),
  "longitude" numeric(9,6),
  "timezone" text default 'Africa/Cairo'::text not null,
  "currency" text default 'EGP'::text not null,
  "currency_label" text default 'ج.م'::text not null,
  "is_active" boolean default true not null,
  "created_at" timestamptz default now() not null,
  "updated_at" timestamptz default now() not null,
  "subscription_status" text default 'active'::text not null,
  "subscription_changed_at" timestamptz,
  "subscription_changed_by" uuid,
  "subscription_note" text,
  "subscription_due_on" date,
  "subscription_grace_days" integer default 1 not null,
  "brand_color" text,
  "logo_url" text,
  "cover_url" text,
  "theme_overrides" jsonb,
  "address_en" text,
  "description_en" text,
  "poster_layout" jsonb,
  "addon_blocked_sizes" text[] default '{}'::text[] not null,
  "delivery_enabled" boolean default false not null,
  "delivery_name" text default 'دليفري'::text not null,
  "delivery_minimum" numeric(10,2) default 0 not null,
  "delivery_hours" jsonb default '{}'::jsonb not null,
  "delivery_areas" jsonb default '[]'::jsonb not null,
  "delivery_payment_cash" boolean default true not null,
  "delivery_payment_vodafone" boolean default false not null,
  "delivery_vodafone_number" text,
  "delivery_estimate" text
);
create table if not exists public."table_sessions" (
  "id" uuid default gen_random_uuid() not null,
  "shop_id" text not null,
  "table_number" integer not null,
  "status" text default 'open'::text not null,
  "opened_at" timestamptz default now() not null,
  "closed_at" timestamptz
);

-- keys and checks
alter table public."menu_addons" add constraint "menu_addons_pkey" PRIMARY KEY (shop_id, id);
alter table public."menu_catalog" add constraint "menu_catalog_pkey" PRIMARY KEY (shop_id, product_id, size);
alter table public."menu_categories" add constraint "menu_categories_pkey" PRIMARY KEY (shop_id, id);
alter table public."menu_product_addons_off" add constraint "menu_product_addons_off_pkey" PRIMARY KEY (shop_id, product_id);
alter table public."menu_product_addons" add constraint "menu_product_addons_pkey" PRIMARY KEY (shop_id, product_id, addon_id);
alter table public."menu_size_labels" add constraint "menu_size_labels_pkey" PRIMARY KEY (label_ar);
alter table public."menu_size_rename_log" add constraint "menu_size_rename_log_pkey" PRIMARY KEY (shop_id, product_id, old_label);
alter table public."order_driver_events" add constraint "order_driver_events_pkey" PRIMARY KEY (id);
alter table public."order_driver_links" add constraint "order_driver_links_pkey" PRIMARY KEY (id);
alter table public."order_driver_throttle" add constraint "order_driver_throttle_pkey" PRIMARY KEY (token_hash);
alter table public."order_items" add constraint "order_items_pkey" PRIMARY KEY (id);
alter table public."order_status_events" add constraint "order_status_events_pkey" PRIMARY KEY (id);
alter table public."orders" add constraint "orders_pkey" PRIMARY KEY (id);
alter table public."platform_admins" add constraint "platform_admins_pkey" PRIMARY KEY (user_id);
alter table public."push_config" add constraint "push_config_pkey" PRIMARY KEY (id);
alter table public."push_deliveries" add constraint "push_deliveries_pkey" PRIMARY KEY (order_id);
alter table public."push_subscriptions" add constraint "push_subscriptions_pkey" PRIMARY KEY (id);
alter table public."shop_members" add constraint "shop_members_pkey" PRIMARY KEY (shop_id, user_id);
alter table public."shop_subscription_events" add constraint "shop_subscription_events_pkey" PRIMARY KEY (id);
alter table public."shop_tables" add constraint "shop_tables_pkey" PRIMARY KEY (shop_id, table_number);
alter table public."shops" add constraint "shops_pkey" PRIMARY KEY (id);
alter table public."table_sessions" add constraint "table_sessions_pkey" PRIMARY KEY (id);
alter table public."order_driver_links" add constraint "order_driver_links_token_hash_key" UNIQUE (token_hash);
alter table public."orders" add constraint "orders_public_token_key" UNIQUE (public_token);
alter table public."orders" add constraint "orders_shop_display_code_key" UNIQUE (shop_id, display_code);
alter table public."push_subscriptions" add constraint "push_subscriptions_endpoint_key" UNIQUE (endpoint);
alter table public."menu_addons" add constraint "menu_addons_shop_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."menu_catalog" add constraint "menu_catalog_shop_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."menu_categories" add constraint "menu_categories_shop_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."menu_product_addons_off" add constraint "menu_product_addons_off_shop_id_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."menu_product_addons" add constraint "menu_product_addons_shop_id_addon_id_fkey" FOREIGN KEY (shop_id, addon_id) REFERENCES menu_addons(shop_id, id) ON DELETE CASCADE;
alter table public."menu_product_addons" add constraint "menu_product_addons_shop_id_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."order_driver_events" add constraint "order_driver_events_link_id_fkey" FOREIGN KEY (link_id) REFERENCES order_driver_links(id) ON DELETE SET NULL;
alter table public."order_driver_events" add constraint "order_driver_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
alter table public."order_driver_links" add constraint "order_driver_links_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
alter table public."order_items" add constraint "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
alter table public."order_status_events" add constraint "order_status_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
alter table public."orders" add constraint "orders_shop_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE RESTRICT;
alter table public."orders" add constraint "orders_table_session_fkey" FOREIGN KEY (table_session_id) REFERENCES table_sessions(id) ON DELETE SET NULL;
alter table public."push_deliveries" add constraint "push_deliveries_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
alter table public."push_subscriptions" add constraint "push_subscriptions_shop_id_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."push_subscriptions" add constraint "push_subscriptions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."shop_members" add constraint "shop_members_shop_id_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."shop_members" add constraint "shop_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."shop_subscription_events" add constraint "shop_subscription_events_shop_id_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."shop_tables" add constraint "shop_tables_shop_id_fkey" FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE;
alter table public."table_sessions" add constraint "table_sessions_table_fkey" FOREIGN KEY (shop_id, table_number) REFERENCES shop_tables(shop_id, table_number) ON DELETE CASCADE;
alter table public."menu_addons" add constraint "menu_addons_id_check" CHECK ((id ~ '^[a-z0-9_-]+$'::text));
alter table public."menu_addons" add constraint "menu_addons_name_check" CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)));
alter table public."menu_addons" add constraint "menu_addons_price_check" CHECK (((price >= (0)::numeric) AND (price <= 999999.99)));
alter table public."menu_catalog" add constraint "menu_catalog_unit_price_check" CHECK ((unit_price >= (0)::numeric));
alter table public."menu_categories" add constraint "menu_categories_id_check" CHECK ((id ~ '^[a-z0-9-]+$'::text));
alter table public."menu_categories" add constraint "menu_categories_name_check" CHECK ((char_length(TRIM(BOTH FROM name)) > 0));
alter table public."order_driver_events" add constraint "order_driver_events_kind_check" CHECK ((kind = ANY (ARRAY['opened'::text, 'started'::text, 'delivered'::text])));
alter table public."order_items" add constraint "order_items_addons_array_check" CHECK ((jsonb_typeof(addons) = 'array'::text));
alter table public."order_items" add constraint "order_items_addons_total_check" CHECK ((addons_total >= (0)::numeric));
alter table public."order_items" add constraint "order_items_notes_length_check" CHECK (((notes IS NULL) OR (char_length(notes) <= 500)));
alter table public."order_items" add constraint "order_items_quantity_check" CHECK (((quantity > 0) AND (quantity <= 50)));
alter table public."order_items" add constraint "order_items_subtotal_check" CHECK ((subtotal >= (0)::numeric));
alter table public."order_items" add constraint "order_items_unit_price_check" CHECK ((unit_price >= (0)::numeric));
alter table public."orders" add constraint "orders_channel_check" CHECK ((channel = ANY (ARRAY['table'::text, 'menu'::text, 'delivery'::text])));
alter table public."orders" add constraint "orders_delivery_phone_check" CHECK (((channel <> 'delivery'::text) OR ((customer_phone ~ '^01[0125][0-9]{8}$'::text) AND (substr(customer_phone, 3) !~ '^(.)\1{8}$'::text))));
alter table public."orders" add constraint "orders_payment_method_check" CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['cash'::text, 'vodafone_cash'::text]))));
alter table public."orders" add constraint "orders_status_check" CHECK ((status = ANY (ARRAY['new'::text, 'preparing'::text, 'ready'::text, 'on_the_way'::text, 'delivered'::text, 'completed'::text, 'cancelled'::text])));
alter table public."orders" add constraint "orders_total_amount_check" CHECK ((total_amount >= (0)::numeric));
alter table public."push_config" add constraint "push_config_id_check" CHECK (id);
alter table public."shop_members" add constraint "shop_members_role_check" CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'barista'::text])));
alter table public."shop_subscription_events" add constraint "shop_subscription_events_reason_check" CHECK (((reason IS NULL) OR (reason = ANY (ARRAY['manual'::text, 'payment'::text, 'auto_due'::text]))));
alter table public."shop_tables" add constraint "shop_tables_table_number_check" CHECK (((table_number >= 1) AND (table_number <= 200)));
alter table public."shops" add constraint "shops_brand_color_format" CHECK (((brand_color IS NULL) OR (brand_color ~ '^#[0-9A-Fa-f]{6}$'::text)));
alter table public."shops" add constraint "shops_cover_url_length" CHECK (((cover_url IS NULL) OR (((char_length(cover_url) >= 8) AND (char_length(cover_url) <= 600)) AND (cover_url ~~ 'https://%'::text))));
alter table public."shops" add constraint "shops_id_check" CHECK ((id ~ '^[a-z0-9-]{2,40}$'::text));
alter table public."shops" add constraint "shops_logo_url_length" CHECK (((logo_url IS NULL) OR (((char_length(logo_url) >= 8) AND (char_length(logo_url) <= 600)) AND (logo_url ~~ 'https://%'::text))));
alter table public."shops" add constraint "shops_name_ar_check" CHECK ((char_length(btrim(name_ar)) > 0));
alter table public."shops" add constraint "shops_subscription_grace_days_check" CHECK (((subscription_grace_days >= 0) AND (subscription_grace_days <= 90)));
alter table public."shops" add constraint "shops_subscription_status_check" CHECK ((subscription_status = ANY (ARRAY['active'::text, 'suspended'::text])));
alter table public."shops" add constraint "shops_theme_overrides_shape" CHECK (((theme_overrides IS NULL) OR ((jsonb_typeof(theme_overrides) = 'object'::text) AND (length((theme_overrides)::text) <= 2000))));
alter table public."order_items" add constraint "subtotal_matches_line" CHECK ((subtotal = ((quantity)::numeric * (unit_price + addons_total))));
alter table public."table_sessions" add constraint "table_sessions_status_check" CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])));

-- indexes
CREATE INDEX idx_menu_addons_shop ON public.menu_addons USING btree (shop_id, sort_order);
CREATE INDEX idx_menu_catalog_active_order ON public.menu_catalog USING btree (product_sort_order, size_sort_order) WHERE (is_active AND product_is_active);
CREATE INDEX idx_menu_catalog_shop_active ON public.menu_catalog USING btree (shop_id, product_sort_order, size_sort_order) WHERE (is_active AND product_is_active);
CREATE INDEX idx_menu_categories_shop ON public.menu_categories USING btree (shop_id, sort_order);
CREATE INDEX idx_order_items_order_id ON public.order_items USING btree (order_id);
CREATE INDEX idx_order_status_events_order ON public.order_status_events USING btree (order_id, at DESC);
CREATE INDEX idx_order_status_events_shop ON public.order_status_events USING btree (shop_id, at DESC);
CREATE INDEX idx_orders_public_token ON public.orders USING btree (public_token);
CREATE INDEX idx_orders_shop_created ON public.orders USING btree (shop_id, created_at DESC);
CREATE INDEX idx_orders_shop_status_created ON public.orders USING btree (shop_id, status, created_at DESC);
CREATE INDEX idx_orders_status_created ON public.orders USING btree (status, created_at DESC);
CREATE INDEX idx_push_subscriptions_shop ON public.push_subscriptions USING btree (shop_id);
CREATE INDEX idx_shop_members_user ON public.shop_members USING btree (user_id);
CREATE INDEX order_driver_events_order_idx ON public.order_driver_events USING btree (order_id, at DESC);
CREATE INDEX order_driver_links_order_idx ON public.order_driver_links USING btree (order_id, created_at DESC);
CREATE INDEX shop_subscription_events_shop_idx ON public.shop_subscription_events USING btree (shop_id, changed_at DESC);
CREATE UNIQUE INDEX shop_tables_access_token_key ON public.shop_tables USING btree (access_token);
CREATE UNIQUE INDEX table_sessions_one_open_per_table ON public.table_sessions USING btree (shop_id, table_number) WHERE (status = 'open'::text);
CREATE INDEX table_sessions_shop_idx ON public.table_sessions USING btree (shop_id, opened_at DESC);

-- functions
CREATE OR REPLACE FUNCTION public.admin_add_size(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare added public.menu_catalog; next_order integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  if nullif(trim(p_size), '') is null then raise exception 'Size is required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  if exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id) and size = trim(p_size)) then raise exception 'Duplicate product and size'; end if;
  select coalesce(max(size_sort_order), 0) + 1 into next_order from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id);
  insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
  select shop_id, product_id, product_name, trim(p_size), p_unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, next_order, true, product_is_active
    from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id) limit 1
  returning * into added;
  return added;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_menu_addon(p_shop_id text, p_name text, p_price numeric, p_sort_order integer DEFAULT NULL::integer, p_id text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS SETOF menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare item jsonb; item_size text; item_price numeric; item_order integer := 0; product_order integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product ID, name, and category are required'; end if;
  if exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id)) then raise exception 'Product ID already exists'; end if;
  if p_sizes is null or jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) = 0 then raise exception 'At least one size is required'; end if;
  select coalesce(max(product_sort_order), 0) + 1 into product_order from public.menu_catalog where shop_id = p_shop_id;
  for item in select value from jsonb_array_elements(p_sizes) loop
    item_order := item_order + 1;
    if jsonb_typeof(item) <> 'object' or nullif(trim(item->>'size'), '') is null then raise exception 'Invalid size'; end if;
    if item->>'price' is null or item->>'price' !~ '^[0-9]+(\.[0-9]{1,2})?$' then raise exception 'Invalid price'; end if;
    item_size := trim(item->>'size'); item_price := (item->>'price')::numeric;
    if item_price <= 0 or item_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
    if (select count(*) from jsonb_array_elements(p_sizes) other where trim(other->>'size') = item_size) > 1 then raise exception 'Duplicate product and size'; end if;
    insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order, is_active, product_is_active)
    values (p_shop_id, trim(p_product_id), trim(p_product_name), item_size, item_price, nullif(trim(coalesce(p_ingredients, '')), ''), trim(p_category_id), trim(p_category_name), nullif(trim(coalesce(p_subcategory_id, '')), ''), nullif(trim(coalesce(p_subcategory_name, '')), ''), product_order, item_order, true, true);
  end loop;
  return query select * from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id) order by size_sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_product_auto(p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS SETOF menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_product_id text;
  v_next_id bigint;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('menu_catalog_product_id_sequence:' || p_shop_id)::bigint
  );
  select coalesce(max(substring(mc.product_id from '^p([0-9]+)')::bigint), 0) + 1
    into v_next_id
    from public.menu_catalog as mc
   where mc.shop_id = p_shop_id
     and mc.product_id ~ '^p[0-9]+$';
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
        p_subcategory_name,
        p_shop_id
      );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_completed_orders(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare removed integer;
begin
  -- Only the platform owner may wipe a shop's completed orders: this deletes the
  -- shop's own history, so shop membership is not enough.
  perform public.assert_platform_admin();
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  delete from public.orders where shop_id = p_shop_id and status = 'completed';
  get diagnostics removed = row_count;
  return removed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_menu_addon(p_id text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_menu_category(p_id text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if exists (select 1 from public.menu_catalog where shop_id = p_shop_id and category_id = trim(p_id)) then raise exception 'Category has products'; end if;
  delete from public.menu_categories where shop_id = p_shop_id and id = trim(p_id);
  if not found then raise exception 'Category not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_order(p_order_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare code text;
begin
  perform public.assert_platform_admin();
  if p_order_id is null then raise exception 'Order is required'; end if;
  delete from public.orders where id = p_order_id returning display_code into code;
  if code is null then raise exception 'Order not found'; end if;
  return code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_product(p_product_id text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed integer; v_active boolean;
begin
  perform public.assert_shop_member(p_shop_id, array['owner','admin']);
  if nullif(btrim(p_shop_id),'') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id),'') is null then raise exception 'Product is required'; end if;
  select bool_or(product_is_active) into v_active from public.menu_catalog
   where shop_id = p_shop_id and product_id = trim(p_product_id);
  if v_active is null then raise exception 'Product not found'; end if;
  if v_active then raise exception 'Product is active'; end if;
  delete from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_delivery_settings(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare row_json jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner','admin']);
  select jsonb_build_object(
           'enabled', coalesce(s.delivery_enabled, false),
           'name', coalesce(s.delivery_name, 'دليفري'),
           'minimum', coalesce(s.delivery_minimum, 0),
           'hours', coalesce(s.delivery_hours, '{}'::jsonb),
           'areas', coalesce(s.delivery_areas, '[]'::jsonb),
           'payment_cash', coalesce(s.delivery_payment_cash, true),
           'payment_vodafone', coalesce(s.delivery_payment_vodafone, false),
           'vodafone_number', coalesce(s.delivery_vodafone_number, ''),
           'estimate', coalesce(s.delivery_estimate, ''),
           'latitude', s.latitude,
           'longitude', s.longitude
         )
    into row_json
    from public.shops s
   where s.id = p_shop_id;
  if row_json is null then raise exception 'Unknown shop'; end if;
  return row_json;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_next_product_id(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_next_id bigint;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  select coalesce(max(substring(mc.product_id from '^p([0-9]+)')::bigint), 0) + 1
    into v_next_id
    from public.menu_catalog as mc
   where mc.shop_id = p_shop_id
     and mc.product_id ~ '^p[0-9]+$';
  return 'p' || v_next_id::text;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_tables(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  result jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  select coalesce(jsonb_agg(row_json order by table_number), '[]'::jsonb)
    into result
  from (
    select t.table_number,
           jsonb_build_object(
             'table_number', t.table_number,
             'session_id', s.id,
             'opened_at', s.opened_at,
             'orders_count', coalesce(o.orders_count, 0),
             'orders_total', coalesce(o.orders_total, 0)
           ) as row_json
      from public.shop_tables t
      left join public.table_sessions s
        on s.shop_id = t.shop_id and s.table_number = t.table_number and s.status = 'open'
      left join (
        select o.table_number, count(*) as orders_count, sum(o.total_amount) as orders_total
          from public.orders o
         where o.shop_id = p_shop_id
           and o.table_number is not null
           and o.status <> 'completed'
         group by o.table_number
      ) o on o.table_number = t.table_number
     where t.shop_id = p_shop_id
  ) t;

  return result;
end;$function$;

CREATE OR REPLACE FUNCTION public.admin_move_menu_category(p_id text, p_direction integer, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare a public.menu_categories; b public.menu_categories;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  select * into a from public.menu_categories where shop_id = p_shop_id and id = trim(p_id);
  if not found then raise exception 'Category not found'; end if;
  if p_direction < 0 then
    select * into b from public.menu_categories where shop_id = p_shop_id and sort_order < a.sort_order order by sort_order desc, id desc limit 1;
  else
    select * into b from public.menu_categories where shop_id = p_shop_id and sort_order > a.sort_order order by sort_order, id limit 1;
  end if;
  if found then
    update public.menu_categories set sort_order = -1 where shop_id = p_shop_id and id = a.id;
    update public.menu_categories set sort_order = a.sort_order where shop_id = p_shop_id and id = b.id;
    update public.menu_categories set sort_order = b.sort_order where shop_id = p_shop_id and id = a.id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_patch_delivery_settings(p_shop_id text, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  allowed constant text[] := array[
    'enabled', 'name', 'minimum', 'hours', 'areas',
    'payment_cash', 'payment_vodafone', 'vodafone_number', 'estimate',
    'latitude', 'longitude'
  ];
  bad text;
  current_settings jsonb;
  merged jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'Invalid delivery patch';
  end if;

  select k into bad from jsonb_object_keys(p_patch) as k where k <> all (allowed) limit 1;
  if bad is not null then
    raise exception 'Unknown delivery field: %', bad;
  end if;

  -- The row is held until this transaction ends, so another device's save either
  -- lands before the read below or waits for this one to finish.
  perform 1 from public.shops where id = p_shop_id for update;
  if not found then
    raise exception 'Shop not found';
  end if;

  select public.admin_get_delivery_settings(p_shop_id) into current_settings;
  merged := coalesce(current_settings, '{}'::jsonb) || p_patch;
  return public.admin_save_delivery_settings(p_shop_id, merged);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_save_delivery_settings(p_shop_id text, p_settings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  day_key text;
  day_val jsonb;
  area jsonb;
  clean_areas jsonb := '[]'::jsonb;
  clean_hours jsonb := '{}'::jsonb;
  vodafone text;
begin
  perform public.assert_shop_member(p_shop_id, array['owner','admin']);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Invalid delivery settings';
  end if;

  if jsonb_typeof(coalesce(p_settings->'hours','{}'::jsonb)) <> 'object' then
    raise exception 'Invalid delivery hours';
  end if;
  for day_key, day_val in select key, value from jsonb_each(coalesce(p_settings->'hours','{}'::jsonb)) loop
    if day_key !~ '^[0-6]$' then raise exception 'Invalid day in delivery hours'; end if;
    if jsonb_typeof(day_val) <> 'object' then raise exception 'Invalid delivery hours'; end if;
    if coalesce((day_val->>'closed')::boolean, false) then
      clean_hours := clean_hours || jsonb_build_object(day_key, jsonb_build_object('closed', true));
    else
      if coalesce(day_val->>'open','') !~ '^[0-2][0-9]:[0-5][0-9]$'
         or coalesce(day_val->>'close','') !~ '^[0-2][0-9]:[0-5][0-9]$' then
        raise exception 'Invalid delivery hours';
      end if;
      clean_hours := clean_hours || jsonb_build_object(day_key, jsonb_build_object(
        'open', day_val->>'open', 'close', day_val->>'close'));
    end if;
  end loop;

  if jsonb_typeof(coalesce(p_settings->'areas','[]'::jsonb)) <> 'array' then
    raise exception 'Invalid delivery areas';
  end if;
  if jsonb_array_length(coalesce(p_settings->'areas','[]'::jsonb)) > 40 then
    raise exception 'Too many delivery areas';
  end if;
  for area in select value from jsonb_array_elements(coalesce(p_settings->'areas','[]'::jsonb)) loop
    if nullif(btrim(area->>'name'), '') is null or char_length(area->>'name') > 60 then
      raise exception 'Each delivery area needs a name';
    end if;
    if coalesce(area->>'fee','') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
      raise exception 'Each delivery area needs a fee';
    end if;
    if nullif(btrim(area->>'id'), '') is null or char_length(area->>'id') > 40 then
      raise exception 'Invalid delivery area id';
    end if;
    if coalesce(area->>'radius_km', '') <> ''
       and (coalesce(area->>'radius_km','0') !~ '^[0-9]+(\.[0-9]{1,2})?$'
            or (area->>'radius_km')::numeric > 100) then
      raise exception 'Invalid delivery radius';
    end if;
    clean_areas := clean_areas || jsonb_build_array(jsonb_build_object(
      'id', area->>'id',
      'name', btrim(area->>'name'),
      'fee', (area->>'fee')::numeric,
      'active', coalesce((area->>'active')::boolean, true),
      'radius_km', nullif(area->>'radius_km', '')::numeric
    ));
  end loop;

  if coalesce(p_settings->>'minimum','0') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    raise exception 'Invalid delivery minimum';
  end if;

  if coalesce(p_settings->>'latitude', '') <> ''
     and (p_settings->>'latitude')::numeric not between -90 and 90 then
    raise exception 'Invalid shop location';
  end if;
  if coalesce(p_settings->>'longitude', '') <> ''
     and (p_settings->>'longitude')::numeric not between -180 and 180 then
    raise exception 'Invalid shop location';
  end if;
  if exists (
       select 1 from jsonb_array_elements(clean_areas) a
        where coalesce((a->>'radius_km')::numeric, 0) > 0
     )
     and (nullif(p_settings->>'latitude', '') is null or nullif(p_settings->>'longitude', '') is null) then
    raise exception 'Set the shop location first';
  end if;

  vodafone := nullif(btrim(coalesce(p_settings->>'vodafone_number','')), '');
  if coalesce((p_settings->>'payment_vodafone')::boolean, false) and vodafone is null then
    raise exception 'A Vodafone Cash number is required';
  end if;
  if vodafone is not null and char_length(vodafone) > 24 then
    raise exception 'Invalid Vodafone Cash number';
  end if;

  update public.shops s set
    delivery_enabled = coalesce((p_settings->>'enabled')::boolean, false),
    delivery_name = coalesce(nullif(btrim(p_settings->>'name'), ''), 'دليفري'),
    delivery_minimum = (p_settings->>'minimum')::numeric,
    delivery_hours = clean_hours,
    delivery_areas = clean_areas,
    delivery_payment_cash = coalesce((p_settings->>'payment_cash')::boolean, true),
    delivery_payment_vodafone = coalesce((p_settings->>'payment_vodafone')::boolean, false),
    delivery_vodafone_number = vodafone,
    delivery_estimate = nullif(btrim(coalesce(p_settings->>'estimate','')), ''),
    latitude = nullif(p_settings->>'latitude', '')::numeric,
    longitude = nullif(p_settings->>'longitude', '')::numeric
  where s.id = p_shop_id;
  if not found then raise exception 'Unknown shop'; end if;

  return public.admin_get_delivery_settings(p_shop_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_addon_blocked_sizes(p_sizes text[], p_shop_id text DEFAULT 'alharam'::text)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_addon_english(p_id text, p_name_en text, p_en_reviewed boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if pg_catalog.char_length(coalesce(p_name_en, '')) > 80 then raise exception 'Invalid English text'; end if;
  update public.menu_addons
     set name_en = nullif(pg_catalog.btrim(coalesce(p_name_en, '')), ''),
         en_reviewed = coalesce(p_en_reviewed, false)
   where shop_id = p_shop_id
     and id = p_id;
  if not found then raise exception 'Add-on not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_category_english(p_id text, p_name_en text, p_en_reviewed boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if pg_catalog.char_length(coalesce(p_name_en, '')) > 80 then raise exception 'Invalid English text'; end if;
  update public.menu_categories
     set name_en = nullif(btrim(coalesce(p_name_en, '')), ''),
         en_reviewed = coalesce(p_en_reviewed, false)
   where shop_id = p_shop_id
     and id = p_id;
  if not found then raise exception 'Category not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_active(p_product_id text, p_is_active boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or not exists (select 1 from public.menu_catalog where shop_id = p_shop_id and product_id = trim(p_product_id)) then raise exception 'Product not found'; end if;
  update public.menu_catalog set product_is_active = p_is_active
   where shop_id = p_shop_id and product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_addons(p_product_id text, p_allowed jsonb, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_addons_off(p_product_id text, p_off boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_english(p_product_id text, p_product_name_en text, p_ingredients_en text, p_en_reviewed boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare updated integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_product_id), '') is null then raise exception 'Product is required'; end if;
  if pg_catalog.char_length(coalesce(p_product_name_en, '')) > 120
     or pg_catalog.char_length(coalesce(p_ingredients_en, '')) > 400 then
    raise exception 'Invalid English text';
  end if;
  update public.menu_catalog
     set product_name_en = nullif(pg_catalog.btrim(coalesce(p_product_name_en, '')), ''),
         ingredients_en  = nullif(pg_catalog.btrim(coalesce(p_ingredients_en, '')), ''),
         en_reviewed     = coalesce(p_en_reviewed, false)
   where shop_id = p_shop_id
     and product_id = p_product_id;
  get diagnostics updated = row_count;
  if updated = 0 then raise exception 'Product not found'; end if;
  return updated;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_position(p_product_id text, p_position integer DEFAULT NULL::integer, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_product_seasonal_price(p_product_id text, p_seasonal_price boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_changed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_shop_id), '') is null then
    raise exception 'Shop is required';
  end if;
  if nullif(pg_catalog.btrim(p_product_id), '') is null then
    raise exception 'Product ID is required';
  end if;

  update public.menu_catalog
     set seasonal_price = coalesce(p_seasonal_price, false)
   where shop_id = p_shop_id
     and product_id = pg_catalog.btrim(p_product_id);

  get diagnostics v_changed = row_count;
  if v_changed = 0 then
    raise exception 'Product not found';
  end if;
  return v_changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_size_active(p_product_id text, p_size text, p_is_active boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed public.menu_catalog;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  update public.menu_catalog set is_active = p_is_active
   where shop_id = p_shop_id and product_id = trim(p_product_id) and size = trim(p_size)
  returning * into changed;
  if not found then raise exception 'Product or size not found'; end if;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_table_count(p_shop_id text, p_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  removed integer := 0;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  if p_count is null or p_count < 0 or p_count > 200 then
    raise exception 'Table count must be between 0 and 200';
  end if;
  if not exists (select 1 from public.shops where id = p_shop_id) then
    raise exception 'Unknown shop';
  end if;

  insert into public.shop_tables (shop_id, table_number)
  select p_shop_id, n from generate_series(1, p_count) as n
  on conflict (shop_id, table_number) do nothing;

  -- A table that is in use right now is never removed, even when the owner
  -- lowers the count: its guests are still sitting at it.
  with gone as (
    delete from public.shop_tables t
     where t.shop_id = p_shop_id
       and t.table_number > p_count
       and not exists (
         select 1 from public.table_sessions s
          where s.shop_id = t.shop_id and s.table_number = t.table_number and s.status = 'open'
       )
    returning 1
  )
  select count(*) into removed from gone;

  return jsonb_build_object('count', p_count, 'removed', removed);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_table_tokens(p_shop_id text)
 RETURNS TABLE(table_number integer, access_token uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner','admin','barista']);
  return query
    select t.table_number, t.access_token
      from public.shop_tables t
     where t.shop_id = p_shop_id
     order by t.table_number;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_menu_addon(p_id text, p_name text, p_price numeric, p_is_active boolean, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(pg_catalog.btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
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
   where shop_id = p_shop_id
     and id = p_id;
  if not found then raise exception 'Add-on not found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_product(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text DEFAULT NULL::text, p_subcategory_id text DEFAULT NULL::text, p_subcategory_name text DEFAULT NULL::text, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare changed integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_product_name), '') is null or nullif(trim(p_category_id), '') is null or nullif(trim(p_category_name), '') is null then raise exception 'Product name and category are required'; end if;
  update public.menu_catalog set product_name = trim(p_product_name), category_id = trim(p_category_id), category_name = trim(p_category_name), ingredients = nullif(trim(coalesce(p_ingredients, '')), ''), subcategory_id = nullif(trim(coalesce(p_subcategory_id, '')), ''), subcategory_name = nullif(trim(coalesce(p_subcategory_name, '')), '')
   where shop_id = p_shop_id and product_id = trim(p_product_id);
  get diagnostics changed = row_count;
  if changed = 0 then raise exception 'Product not found'; end if;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_upsert_menu_category(p_id text, p_name text, p_image_url text DEFAULT NULL::text, p_sort_order integer DEFAULT NULL::integer, p_is_active boolean DEFAULT true, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_categories
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare result public.menu_categories;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_id), '') is null or trim(p_id) !~ '^[a-z0-9-]+$' or nullif(trim(p_name), '') is null then raise exception 'Invalid category'; end if;
  insert into public.menu_categories (shop_id, id, name, image_url, sort_order, is_active)
  values (
    p_shop_id, trim(p_id), trim(p_name), nullif(trim(coalesce(p_image_url, '')), ''),
    coalesce(p_sort_order, (select coalesce(max(sort_order), 0) + 1 from public.menu_categories where shop_id = p_shop_id)),
    p_is_active
  )
  on conflict (shop_id, id) do update
    set name = excluded.name, image_url = excluded.image_url,
        sort_order = excluded.sort_order, is_active = excluded.is_active
  returning * into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.advance_order_status(p_order_id uuid, p_new_status text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  changed public.orders;
  order_shop text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_new_status = 'cancelled' then
    raise exception 'Cancelling an order goes through cancel_order, with a reason';
  end if;

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- Any member of this shop may move an order forward, and the platform owner may too.
  perform public.assert_shop_member(order_shop, array['owner','admin','barista']);

  update public.orders o
     set status = p_new_status,
         updated_at = now()
   where o.id = p_order_id;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.am_i_platform_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if auth.uid() is null then
    return false;
  end if;
  return exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.assert_admin()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then raise exception 'Admin role required'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.assert_platform_admin()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then
    raise exception 'Not allowed';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.assert_shop_member(p_shop_id text, p_roles text[] DEFAULT ARRAY['owner'::text, 'admin'::text, 'barista'::text])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- The platform admin is the one login that belongs to the platform, not to a
  -- single shop, so the membership row is not the right test for it.
  if public.am_i_platform_admin() then
    return;
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    -- One message for every case: not a member, or a member with a lower role.
    -- It never says whether the shop exists.
    raise exception 'Not allowed for this shop';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_order(p_order_id uuid, p_reason text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  changed public.orders;
  order_shop text;
  reason text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- Turning an order away is the owner's call, exactly like reviewing one.
  perform public.assert_shop_member(order_shop, array['owner','admin']);

  reason := nullif(btrim(coalesce(p_reason, '')), '');
  if reason is null or char_length(reason) < 3 then
    raise exception 'A reason is required to cancel';
  end if;

  update public.orders o
     set status = 'cancelled',
         cancel_reason = reason,
         cancelled_at = now(),
         reviewed_at = coalesce(o.reviewed_at, now()),
         updated_at = now()
   where o.id = p_order_id
     and o.status in ('new', 'preparing', 'ready', 'on_the_way');

  if not found then
    raise exception 'This order can no longer be cancelled';
  end if;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.canonical_size(p_label text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case btrim(coalesce(p_label, ''))
           when '' then null
           when 'السعر' then null
           when 'ص' then 'L'
           when 'ك' then 'J'
           else btrim(p_label)
         end;
$function$;

CREATE OR REPLACE FUNCTION public.close_driver_links_on_final()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  if new.status in ('delivered', 'completed', 'cancelled')
     and (old.status is distinct from new.status) then
    update public.order_driver_links
       set closed_at = now()
     where order_id = new.id and revoked_at is null and closed_at is null;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.close_table_session(p_shop_id text, p_table_number integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  closed_id uuid;
  closed_at_ts timestamptz := now();
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

  update public.table_sessions s
     set status = 'closed', closed_at = closed_at_ts
   where s.shop_id = p_shop_id
     and s.table_number = p_table_number
     and s.status = 'open'
  returning s.id into closed_id;

  return jsonb_build_object(
    'table_number', p_table_number,
    'closed', closed_id is not null,
    'session_id', closed_id,
    'closed_at', closed_at_ts
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_driver_link(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  o public.orders;
  raw_token text;
  link_id uuid;
  expires timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then
    raise exception 'Order not found';
  end if;

  -- Same rule as the rest of the console: the shop's owner or admin, or the
  -- platform owner inside any shop.
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin']);

  if o.channel is distinct from 'delivery' then
    raise exception 'Only a delivery order gets a driver link';
  end if;
  -- 'new' is allowed: the cashier can prepare the link while still reviewing the
  -- order, and the driver page says the order is not ready yet until it is.
  if o.status not in ('new', 'preparing', 'ready', 'on_the_way') then
    raise exception 'A driver link is only for a live delivery order';
  end if;

  -- One live link per order: minting again closes the previous one.
  update public.order_driver_links
     set closed_at = now(), revoked_by = auth.uid()
   where order_id = o.id and revoked_at is null and closed_at is null;

  raw_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  expires := now() + interval '12 hours';

  insert into public.order_driver_links (order_id, shop_id, token_hash, created_by, expires_at)
  values (o.id, o.shop_id, public.driver_token_hash(raw_token), auth.uid(), expires)
  returning id into link_id;

  return jsonb_build_object(
    'link_id', link_id,
    'token', raw_token,
    'expires_at', expires
  );
end;
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION public.create_order(p_items jsonb, p_shop_id text DEFAULT 'alharam'::text, p_table_session uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  item jsonb;
  catalog_row record;
  new_order public.orders;
  session_row public.table_sessions;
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

  -- Dine-in only: an order must come from a table that is open right now.
  if p_table_session is null then
    raise exception 'Table is required to place an order';
  end if;
  select * into session_row
    from public.table_sessions s
   where s.id = p_table_session and s.shop_id = p_shop_id and s.status = 'open';
  if not found then
    raise exception 'Table session is closed';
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
      insert into public.orders (shop_id, display_code, status, total_amount, table_session_id, table_number)
      values (p_shop_id, generated_code, 'new', item_total, session_row.id, session_row.table_number)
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
    'created_at', new_order.created_at,
    'table_number', new_order.table_number
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_completed_orders_by_id(p_shop_id text, p_ids uuid[], p_months integer DEFAULT 3)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_months integer := greatest(1, least(coalesce(p_months, 3), 60));
  v_removed integer;
begin
  if nullif(btrim(coalesce(p_shop_id, '')), '') is null then
    raise exception 'Shop is required';
  end if;
  -- No list, nothing to delete. The function never falls back to a cutoff query.
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;
  if not public.am_i_platform_admin() then
    perform public.assert_shop_member(p_shop_id, array['owner']);
  end if;

  -- The id list is the whole selection. Every row is still checked against this shop,
  -- a completed status and the window, so a forged id for a live order removes nothing.
  delete from public.orders
   where id = any (p_ids)
     and shop_id = p_shop_id
     and public.order_is_settled(status, channel)
     and created_at < now() - make_interval(months => v_months);
  get diagnostics v_removed = row_count;
  return coalesce(v_removed, 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_completed_orders_older_than(p_shop_id text, p_months integer DEFAULT 3)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_months integer := greatest(1, least(coalesce(p_months, 3), 60));
  v_removed integer;
begin
  if nullif(btrim(coalesce(p_shop_id, '')), '') is null then
    raise exception 'Shop is required';
  end if;

  -- The shop's owner, or the platform admin. Not a barista, not a manager.
  if not public.am_i_platform_admin() then
    perform public.assert_shop_member(p_shop_id, array['owner']);
  end if;

  delete from public.orders
   where shop_id = p_shop_id
     and status = 'completed'
     and created_at < now() - make_interval(months => v_months);

  get diagnostics v_removed = row_count;
  return coalesce(v_removed, 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_link_delivered(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  r jsonb;
  o public.orders;
begin
  r := public.driver_resolve(p_token);
  if r->>'reason' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', r->>'reason');
  end if;

  select * into o from public.orders where id = (r->>'order_id')::uuid for update;
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if o.status <> 'on_the_way' then
    return jsonb_build_object('ok', false, 'reason', 'not_on_the_way', 'status', o.status);
  end if;

  update public.orders
     set status = 'delivered', delivered_at = now(), updated_at = now()
   where id = o.id and status = 'on_the_way';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_on_the_way', 'status', o.status);
  end if;

  insert into public.order_driver_events (order_id, link_id, kind) values (o.id, (r->>'link_id')::uuid, 'delivered');
  update public.order_driver_links set closed_at = now(), expires_at = least(expires_at, now()) where id = (r->>'link_id')::uuid;

  return jsonb_build_object('ok', true, 'status', 'delivered', 'delivered_at', now());
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_link_start(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  r jsonb;
  o public.orders;
begin
  r := public.driver_resolve(p_token);
  if r->>'reason' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', r->>'reason');
  end if;

  select * into o from public.orders where id = (r->>'order_id')::uuid for update;
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if o.status <> 'ready' then
    return jsonb_build_object('ok', false, 'reason', 'not_ready', 'status', o.status);
  end if;

  update public.orders
     set status = 'on_the_way', updated_at = now()
   where id = o.id and status = 'ready';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_ready', 'status', o.status);
  end if;

  insert into public.order_driver_events (order_id, link_id, kind) values (o.id, (r->>'link_id')::uuid, 'started');

  return jsonb_build_object('ok', true, 'status', 'on_the_way');
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_link_state(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  o public.orders;
  l public.order_driver_links;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then
    raise exception 'Order not found';
  end if;
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin']);

  select * into l
    from public.order_driver_links
   where order_id = o.id and revoked_at is null and closed_at is null and expires_at > now()
   order by created_at desc
   limit 1;

  if l.id is null then
    return jsonb_build_object('active', false);
  end if;

  return jsonb_build_object(
    'active', true,
    'created_at', l.created_at,
    'expires_at', l.expires_at,
    'first_opened_at', l.first_opened_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_link_view(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  r jsonb;
  o public.orders;
  s public.shops;
  items jsonb;
begin
  r := public.driver_resolve(p_token);
  if r->>'reason' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', r->>'reason');
  end if;

  select * into o from public.orders where id = (r->>'order_id')::uuid;
  -- A finished or cancelled order has no driver page any more.
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  if (r->>'first_opened_at') is null then
    update public.order_driver_links set first_opened_at = now() where id = (r->>'link_id')::uuid;
    insert into public.order_driver_events (order_id, link_id, kind) values (o.id, (r->>'link_id')::uuid, 'opened');
  end if;

  select * into s from public.shops where id = o.shop_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'name', i.product_name_snapshot,
           'size', i.size,
           'quantity', i.quantity,
           'unit_price', i.unit_price,
           'subtotal', i.subtotal,
           'notes', i.notes,
           'addons', i.addons
         ) order by i.id), '[]'::jsonb)
    into items
    from public.order_items i
   where i.order_id = o.id;

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'display_code', o.display_code,
      'status', o.status,
      'shop_name', coalesce(s.name_ar, s.name_en, o.shop_id),
      'shop_logo', s.logo_url,
      'shop_phone', s.phone,
      'customer_name', o.customer_name,
      'customer_phone', o.customer_phone,
      'customer_address', o.customer_address,
      'delivery_area', o.delivery_area,
      'delivery_fee', o.delivery_fee,
      'total_amount', o.total_amount,
      'payment_method', o.payment_method,
      'location', o.customer_location,
      'requested_for', o.requested_for,
      'expires_at', r->'expires_at',
      'items', items
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_resolve(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  h text;
  n integer;
  l public.order_driver_links;
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 200 then
    return jsonb_build_object('reason', 'invalid');
  end if;

  h := public.driver_token_hash(p_token);
  n := public.driver_throttle(h);
  if n > 30 then
    return jsonb_build_object('reason', 'throttled');
  end if;

  select * into l
    from public.order_driver_links
   where token_hash = h
     and revoked_at is null
     and closed_at is null
     and expires_at > now();

  if l.id is null then
    return jsonb_build_object('reason', 'invalid');
  end if;

  return jsonb_build_object(
    'reason', 'ok',
    'link_id', l.id,
    'order_id', l.order_id,
    'expires_at', l.expires_at,
    'first_opened_at', l.first_opened_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_throttle(p_hash text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  n integer;
begin
  insert into public.order_driver_throttle (token_hash, window_start, attempts)
  values (p_hash, now(), 1)
  on conflict (token_hash) do update
    set attempts = case
          when public.order_driver_throttle.window_start < now() - interval '10 minutes' then 1
          else public.order_driver_throttle.attempts + 1
        end,
        window_start = case
          when public.order_driver_throttle.window_start < now() - interval '10 minutes' then now()
          else public.order_driver_throttle.window_start
        end
  returning attempts into n;

  delete from public.order_driver_throttle
   where token_hash <> p_hash
     and window_start < now() - interval '1 hour';

  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.driver_token_hash(p_token text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$function$;

CREATE OR REPLACE FUNCTION public.enforce_status_progression()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  seq text[];
  old_idx int;
  new_idx int;
  live_states text[] := array['new', 'preparing', 'ready', 'on_the_way'];
begin
  if old.status = new.status then
    return new;
  end if;
  -- An order that is finished or already cancelled is history: it cannot be
  -- cancelled again, and it cannot leave the state it ended in.
  if new.status = 'cancelled' then
    if not (old.status = any (live_states)) then
      raise exception 'Invalid status transition: % -> cancelled', old.status;
    end if;
    return new;
  end if;
  seq := case when new.channel = 'delivery'
    then array['new', 'preparing', 'ready', 'on_the_way', 'delivered']
    else array['new', 'preparing', 'ready', 'completed']
  end;
  old_idx := array_position(seq, old.status);
  new_idx := array_position(seq, new.status);
  if new_idx is null or old_idx is null or new_idx <> old_idx + 1 then
    raise exception 'Invalid status transition: % -> %', old.status, new.status;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_addon_settings_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_addon_rules(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_addons(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(id text, name text, price numeric, sort_order integer, name_en text, en_reviewed boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.id, a.name, a.price, a.sort_order, a.name_en, a.en_reviewed
  from public.menu_addons as a
  where a.shop_id = p_shop_id
    and a.is_active
  order by a.sort_order, a.name;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_addons_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(id text, name text, price numeric, is_active boolean, sort_order integer, name_en text, en_reviewed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select a.id, a.name, a.price, a.is_active, a.sort_order, a.name_en, a.en_reviewed
  from public.menu_addons as a
  where a.shop_id = p_shop_id
  order by a.sort_order, a.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_bundle(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'shop', jsonb_build_object(
      'id', s.id, 'name_ar', s.name_ar, 'name_en', s.name_en, 'description', s.description,
      'phone', s.phone, 'whatsapp', s.whatsapp, 'address', s.address, 'map_url', s.map_url,
      'latitude', s.latitude, 'longitude', s.longitude, 'timezone', s.timezone,
      'currency', s.currency, 'currency_label', s.currency_label,
      'brand_color', s.brand_color, 'logo_url', s.logo_url, 'cover_url', s.cover_url,
      'theme_overrides', s.theme_overrides, 'address_en', s.address_en,
      'description_en', s.description_en
    ),
    'catalog', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_id', c.product_id, 'product_name', c.product_name, 'size', c.size,
               'unit_price', c.unit_price, 'ingredients', c.ingredients,
               'category_id', c.category_id, 'category_name', c.category_name,
               'subcategory_id', c.subcategory_id, 'subcategory_name', c.subcategory_name,
               'product_sort_order', c.product_sort_order, 'size_sort_order', c.size_sort_order,
               'is_active', c.is_active, 'product_is_active', c.product_is_active,
               'seasonal_price', c.seasonal_price,
               'product_name_en', c.product_name_en, 'ingredients_en', c.ingredients_en,
               'category_name_en', c.category_name_en, 'subcategory_name_en', c.subcategory_name_en,
               'en_reviewed', c.en_reviewed
             ) order by c.product_sort_order, c.size_sort_order)
        from public.menu_catalog as c
       where c.shop_id = s.id and c.is_active and c.product_is_active
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', k.id, 'name', k.name, 'image_url', k.image_url, 'sort_order', k.sort_order,
               'name_en', k.name_en, 'en_reviewed', k.en_reviewed
             ) order by k.sort_order, k.name)
        from public.menu_categories as k
       where k.shop_id = s.id and k.is_active
    ), '[]'::jsonb),
    'addons', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'name', a.name, 'price', a.price, 'sort_order', a.sort_order,
               'name_en', a.name_en, 'en_reviewed', a.en_reviewed
             ) order by a.sort_order, a.name)
        from public.menu_addons as a
       where a.shop_id = s.id and a.is_active
    ), '[]'::jsonb),
    'size_labels', coalesce((
      select jsonb_agg(jsonb_build_object('label_ar', z.label_ar, 'label_en', z.label_en)
                       order by z.label_ar)
        from public.menu_size_labels as z
    ), '[]'::jsonb)
  )
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_catalog(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  where c.shop_id = p_shop_id
    and c.is_active and c.product_is_active
  order by c.product_sort_order, c.size_sort_order;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_catalog_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active
  from public.menu_catalog c
  where c.shop_id = p_shop_id
  order by c.product_sort_order, c.size_sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_catalog_admin_v2(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean, seasonal_price boolean, product_name_en text, ingredients_en text, category_name_en text, subcategory_name_en text, en_reviewed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price,
         c.product_name_en, c.ingredients_en, c.category_name_en,
         c.subcategory_name_en, c.en_reviewed
  from public.menu_catalog as c
  where c.shop_id = p_shop_id
  order by c.product_sort_order, c.size_sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_catalog_v2(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, product_name text, size text, unit_price numeric, ingredients text, category_id text, category_name text, subcategory_id text, subcategory_name text, product_sort_order integer, size_sort_order integer, is_active boolean, product_is_active boolean, seasonal_price boolean, product_name_en text, ingredients_en text, category_name_en text, subcategory_name_en text, en_reviewed boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.product_id, c.product_name, c.size, c.unit_price,
         c.ingredients, c.category_id, c.category_name,
         c.subcategory_id, c.subcategory_name,
         c.product_sort_order, c.size_sort_order,
         c.is_active, c.product_is_active, c.seasonal_price,
         c.product_name_en, c.ingredients_en, c.category_name_en,
         c.subcategory_name_en, c.en_reviewed
  from public.menu_catalog as c
  where c.shop_id = p_shop_id
    and c.is_active and c.product_is_active
  order by c.product_sort_order, c.size_sort_order;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_categories(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(id text, name text, image_url text, sort_order integer, name_en text, en_reviewed boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select c.id, c.name, c.image_url, c.sort_order, c.name_en, c.en_reviewed
  from public.menu_categories c
  where c.shop_id = p_shop_id
    and c.is_active
  order by c.sort_order, c.name;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_categories_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(id text, name text, image_url text, sort_order integer, is_active boolean, name_en text, en_reviewed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select c.id, c.name, c.image_url, c.sort_order, c.is_active, c.name_en, c.en_reviewed
  from public.menu_categories c
  where c.shop_id = p_shop_id
  order by c.sort_order, c.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_menu_product_addons(p_slug text)
 RETURNS TABLE(product_id text, addon_id text, allowed boolean, allowed_sizes text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select pa.product_id, pa.addon_id, pa.allowed, pa.allowed_sizes
    from public.menu_product_addons as pa
    join public.shops as s on s.id = pa.shop_id
   where s.id = p_slug;
$function$;

CREATE OR REPLACE FUNCTION public.get_order_by_token(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'id', o.id,
    'shop_id', o.shop_id,
    'shop', jsonb_build_object(
      'id', s.id, 'name_ar', s.name_ar, 'name_en', s.name_en,
      'phone', s.phone, 'address', s.address, 'currency_label', s.currency_label
    ),
    'public_token', o.public_token,
    'display_code', o.display_code,
    'status', o.status,
    'channel', o.channel,
    'delivery_confirmed', o.delivery_confirmed,
    'total_amount', o.total_amount,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'table_number', o.table_number,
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
  join public.shops s on s.id = o.shop_id
  where o.public_token = p_token
    and o.created_at >= now() - interval '24 hours';

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_product_addons_admin(p_shop_id text DEFAULT 'alharam'::text)
 RETURNS TABLE(product_id text, addon_id text, allowed boolean, allowed_sizes text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  return query
  select pa.product_id, pa.addon_id, pa.allowed, pa.allowed_sizes
    from public.menu_product_addons as pa
   where pa.shop_id = p_shop_id
   order by pa.product_id, pa.addon_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_shop_billing(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_id text;
  v_status text;
  v_due date;
  v_grace integer;
begin
  select s.id, s.subscription_status, s.subscription_due_on, s.subscription_grace_days
    into v_id, v_status, v_due, v_grace
    from public.shops s
   where s.id = p_shop_id;

  if v_id is null then
    raise exception 'shop_not_found';
  end if;

  -- The owner's business, not the barista's.
  perform public.assert_shop_member(v_id, array['owner', 'admin']);

  return jsonb_build_object(
    'shop_id', v_id,
    'status', v_status,
    'due_on', v_due,
    'grace_days', coalesce(v_grace, 0)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_shop_by_slug(p_slug text)
 RETURNS TABLE(id text, name_ar text, name_en text, description text, phone text, whatsapp text, address text, map_url text, latitude numeric, longitude numeric, timezone text, currency text, currency_label text, brand_color text, logo_url text, cover_url text, theme_overrides jsonb, address_en text, description_en text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.id, s.name_ar, s.name_en, s.description,
         s.phone, s.whatsapp, s.address, s.map_url,
         s.latitude, s.longitude,
         s.timezone, s.currency, s.currency_label,
         s.brand_color, s.logo_url, s.cover_url,
         s.theme_overrides, s.address_en, s.description_en
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

CREATE OR REPLACE FUNCTION public.get_shop_state_by_slug(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select jsonb_build_object(
    'shop_id', s.id,
    'subscription_status', s.subscription_status,
    'subscription_changed_at', s.subscription_changed_at,
    'subscription_note', s.subscription_note,
    'is_active', s.is_active
  )
  from public.shops s
  where s.id = p_slug;
$function$;

CREATE OR REPLACE FUNCTION public.is_shop_staff(p_shop_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
  select auth.uid() is not null
     and (
       public.am_i_platform_admin()
       or exists (
         select 1 from public.shop_members m
          where m.shop_id = p_shop_id and m.user_id = auth.uid()
       )
     );
$function$;

CREATE OR REPLACE FUNCTION public.list_open_tables(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  result jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

  select coalesce(jsonb_agg(row_json order by table_number), '[]'::jsonb)
    into result
  from (
    select s.table_number,
           jsonb_build_object(
             'table_number', s.table_number,
             'session_id', s.id,
             'opened_at', s.opened_at,
             'orders_count', coalesce(o.orders_count, 0),
             'orders_total', coalesce(o.orders_total, 0)
           ) as row_json
      from public.table_sessions s
      left join (
        select o.table_number, count(*) as orders_count, sum(o.total_amount) as orders_total
          from public.orders o
         where o.shop_id = p_shop_id
           and o.table_number is not null
           and o.status <> 'completed'
         group by o.table_number
      ) o on o.table_number = s.table_number
     where s.shop_id = p_shop_id and s.status = 'open'
  ) t;

  return result;
end;$function$;

CREATE OR REPLACE FUNCTION public.list_order_delivery_info(p_order_ids uuid[])
 RETURNS TABLE(id uuid, channel text, customer_name text, customer_phone text, customer_address text, delivery_area text, delivery_fee numeric, delivery_distance_km numeric, payment_method text, delivery_confirmed boolean, customer_location jsonb, requested_for timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  s text;
begin
  -- The board reads delivery details for the orders it already shows. The orders
  -- table itself is closed to shop accounts, so this hands back only the delivery
  -- columns of the shop the caller belongs to, and nothing at all to anyone else.
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_order_ids is null or array_length(p_order_ids, 1) is null then
    return;
  end if;
  if array_length(p_order_ids, 1) > 200 then
    raise exception 'Too many orders';
  end if;
  for s in select distinct o.shop_id from public.orders o where o.id = any(p_order_ids) loop
    perform public.assert_shop_member(s, array['owner','admin','barista']);
  end loop;
  return query
    select o.id, o.channel, o.customer_name, o.customer_phone, o.customer_address,
           o.delivery_area, o.delivery_fee, o.delivery_distance_km,
           o.payment_method, o.delivery_confirmed, o.customer_location, o.requested_for
      from public.orders o
     where o.id = any(p_order_ids)
       and o.channel = 'delivery';
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_orders_archive(p_shop_id text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_status text DEFAULT NULL::text, p_channel text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total integer;
  v_rows jsonb;
begin
  -- History is the shop's own record: its owner or a manager reads it.
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  with filtered as (
    select o.id, o.display_code, o.created_at, o.channel, o.table_number,
           o.customer_name, o.customer_phone, o.total_amount, o.status
      from public.orders o
     where o.shop_id = p_shop_id
       and (p_from is null or o.created_at >= p_from)
       and (p_to is null or o.created_at < p_to)
       and (p_status is null or o.status = p_status)
       and (p_channel is null or o.channel = p_channel)
       and (
         v_search is null
         or o.display_code ilike '%' || v_search || '%'
         or o.customer_phone ilike '%' || v_search || '%'
       )
  ), counted as (
    select count(*)::int as total from filtered
  ), page as (
    select f.* from filtered f order by f.created_at desc limit v_limit offset v_offset
  )
  select
    (select total from counted),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'display_code', p.display_code,
        'created_at', p.created_at,
        'channel', p.channel,
        'table_number', p.table_number,
        'customer_name', p.customer_name,
        'customer_phone', p.customer_phone,
        'total_amount', p.total_amount,
        'status', p.status,
        -- Who handled it: the recorded status change first, then the driver link's
        -- own event. Orders from before the audit table existed have neither, and
        -- the page leaves that cell empty rather than inventing a name.
        'handled_by', coalesce(
          (
            select au.email
              from public.order_status_events e
              join auth.users au on au.id = e.actor_user_id
             where e.order_id = p.id
             order by e.at desc
             limit 1
          ),
          (
            select 'السواق'::text
              from public.order_driver_events de
             where de.order_id = p.id
             order by de.at desc
             limit 1
          )
        )
      ) order by p.created_at desc)
      from page p
    ), '[]'::jsonb)
    into v_total, v_rows;

  return jsonb_build_object('total', coalesce(v_total, 0), 'rows', v_rows);
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_orders_for_day_shop(p_shop_id text, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  result jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner','admin','barista']);

  select coalesce(jsonb_agg(row_json), '[]'::jsonb)
    into result
  from (
    select jsonb_build_object(
      'id', o.id,
      'shop_id', o.shop_id,
      'public_token', o.public_token,
      'display_code', o.display_code,
      'status', o.status,
      'total_amount', o.total_amount,
      'created_at', o.created_at,
      'table_number', o.table_number,
      -- The day report and the dashboard need to tell a delivery order from one
      -- placed at a table or straight off the menu.
      'channel', o.channel,
      'updated_at', o.updated_at,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id, 'order_id', i.order_id, 'product_id', i.product_id,
          'product_name_snapshot', i.product_name_snapshot, 'size', i.size,
          'quantity', i.quantity, 'unit_price', i.unit_price, 'subtotal', i.subtotal,
          'notes', i.notes, 'addons', i.addons, 'addons_total', i.addons_total
        ) order by i.id)
        from public.order_items i
        where i.order_id = o.id
      ), '[]'::jsonb)
    ) as row_json
    from public.orders o
    where o.shop_id = p_shop_id
      and o.created_at >= p_from
      and o.created_at <  p_to
    order by o.created_at
  ) t;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_orders_shop(p_shop_id text, p_limit integer DEFAULT 100, p_final_since timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  result jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

  select coalesce(jsonb_agg(row_json), '[]'::jsonb)
    into result
  from (
    select jsonb_build_object(
      'id', o.id,
      'shop_id', o.shop_id,
      'public_token', o.public_token,
      'display_code', o.display_code,
      'status', o.status,
      'total_amount', o.total_amount,
      'created_at', o.created_at,
      'updated_at', o.updated_at,
      'table_number', o.table_number,
      'table_session_id', o.table_session_id,
      'channel', o.channel,
      'cancel_reason', o.cancel_reason,
      'cancelled_at', o.cancelled_at,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id, 'order_id', i.order_id, 'product_id', i.product_id,
          'product_name_snapshot', i.product_name_snapshot, 'size', i.size,
          'quantity', i.quantity, 'unit_price', i.unit_price, 'subtotal', i.subtotal,
          'notes', i.notes, 'addons', i.addons, 'addons_total', i.addons_total
        ) order by i.id)
        from public.order_items i
        where i.order_id = o.id
      ), '[]'::jsonb)
    ) as row_json
    from public.orders o
    where o.shop_id = p_shop_id
      and (
        p_final_since is null
        or o.status not in ('completed', 'delivered')
        or o.created_at >= p_final_since
      )
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) t;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.log_order_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  if new.status is distinct from old.status then
    insert into public.order_status_events (order_id, shop_id, from_status, to_status, actor_user_id)
    values (new.id, new.shop_id, old.status, new.status, auth.uid());
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_shops()
 RETURNS TABLE(shop_id text, name_ar text, name_en text, role text, is_active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  return query
    select s.id, s.name_ar, s.name_en, m.role, s.is_active
    from public.shop_members m
    join public.shops s on s.id = m.shop_id
    where m.user_id = auth.uid()
    order by s.is_active desc, s.name_ar;
end;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_egyptian_mobile(p_raw text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  cleaned text;
begin
  if p_raw is null then return null; end if;
  -- An Arabic keyboard sends Arabic-Indic digits; both ranges become ASCII.
  cleaned := translate(p_raw, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  cleaned := regexp_replace(cleaned, '[^0-9+]', '', 'g');
  if cleaned like '+20%' then
    cleaned := '0' || substr(cleaned, 4);
  elsif cleaned like '0020%' then
    cleaned := '0' || substr(cleaned, 5);
  elsif cleaned like '20%' and char_length(cleaned) = 12 then
    cleaned := '0' || substr(cleaned, 3);
  end if;
  return nullif(cleaned, '');
end;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_menu_catalog_size()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.size := coalesce(public.canonical_size(new.size), new.size);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.notify_new_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare cfg record;
begin
  select c.webhook_secret, c.site_url into cfg from public.push_config c where c.id;
  if cfg is null then return null; end if;

  perform net.http_post(
    url := cfg.site_url || '/api/push-order',
    body := jsonb_build_object('order_id', new.id),
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', cfg.webhook_secret),
    timeout_milliseconds := 8000
  );
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.open_table_session(p_shop_id text, p_table_number integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  existing public.table_sessions;
begin
  if p_table_number is null or p_table_number < 1 or p_table_number > 200 then
    raise exception 'Unknown table';
  end if;
  if not exists (select 1 from public.shops where id = p_shop_id and is_active) then
    raise exception 'Unknown or inactive shop';
  end if;
  if not exists (
    select 1 from public.shop_tables t
     where t.shop_id = p_shop_id and t.table_number = p_table_number
  ) then
    raise exception 'Unknown table';
  end if;

  -- Joining a visit is all a scan may do. Opening the table is the staff's call,
  -- so a table nobody opened has no session and this refuses.
  select * into existing
    from public.table_sessions s
   where s.shop_id = p_shop_id and s.table_number = p_table_number and s.status = 'open'
   limit 1;

  if not found then
    raise exception 'Table is closed';
  end if;

  return jsonb_build_object(
    'session_id', existing.id, 'shop_id', p_shop_id,
    'table_number', p_table_number, 'opened_at', existing.opened_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.open_table_session_by_token(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  table_row public.shop_tables;
  existing public.table_sessions;
begin
  if p_token is null then raise exception 'Unknown table'; end if;
  select * into table_row from public.shop_tables t where t.access_token = p_token limit 1;
  if table_row.table_number is null then raise exception 'Unknown table'; end if;
  if not exists (select 1 from public.shops s where s.id = table_row.shop_id and s.is_active) then
    raise exception 'Unknown or inactive shop';
  end if;
  -- A scan may only join a visit staff already opened.
  select * into existing
    from public.table_sessions s
   where s.shop_id = table_row.shop_id and s.table_number = table_row.table_number and s.status = 'open'
   limit 1;
  if not found then raise exception 'Table is closed'; end if;
  return jsonb_build_object(
    'session_id', existing.id,
    'shop_id', table_row.shop_id,
    'table_number', table_row.table_number,
    'opened_at', existing.opened_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.order_is_settled(p_status text, p_channel text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  -- An order counts as money only when it is really finished. A delivery order ends at
  -- «تم التسليم» (the driver confirms it), a dine-in order at «مكتمل». Cancelled never
  -- counts. The console uses the same rule in src/lib/settlement.ts.
  select case
    when p_status = 'cancelled' then false
    when p_channel = 'delivery' then p_status in ('delivered', 'completed')
    else p_status = 'completed'
  end
$function$;

CREATE OR REPLACE FUNCTION public.orders_refuse_suspended_shop()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_status text;
begin
  select s.subscription_status into v_status from public.shops s where s.id = new.shop_id;

  if v_status is distinct from 'active' then
    raise exception 'shop_suspended'
      using errcode = '23514',
            hint = 'اشتراك المحل موقوف: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.orders_require_delivery_confirmation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if new.channel = 'delivery'
     and coalesce(new.delivery_confirmed, true) = false
     and new.status <> old.status
     and new.status in ('preparing', 'ready', 'completed') then
    raise exception 'Confirm the delivery order first';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text DEFAULT 'cash'::text, p_customer_location jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  shop_row public.shops;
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
  subtotal numeric(10,2) := 0;
  item_count integer := 0;
  area_row jsonb;
  area_fee numeric(10,2);
  generated_code text;
  local_now timestamp;
  dow integer;
  win jsonb;
  open_at time;
  close_at time;
  today_ok boolean := false;
  yesterday_win jsonb;
  location_json jsonb;
  distance_km numeric;
begin
  if nullif(btrim(p_shop_id), '') is null then
    raise exception 'Shop is required';
  end if;
  select * into shop_row from public.shops where id = p_shop_id and is_active;
  if not found then
    raise exception 'Unknown or inactive shop';
  end if;
  if not coalesce(shop_row.delivery_enabled, false) then
    raise exception 'Delivery is closed for this shop';
  end if;

  p_customer_name := nullif(btrim(p_customer_name), '');
  p_customer_phone := nullif(btrim(p_customer_phone), '');
  p_customer_address := nullif(btrim(p_customer_address), '');
  if p_customer_name is null or char_length(p_customer_name) > 80 then
    raise exception 'Customer name is required';
  end if;
  -- The number is stored in one shape: eleven digits starting 010, 011, 012 or 015.
  -- Anything else a phone can send (spaces, dashes, an Arabic-Indic keyboard, a
  -- +20 or 0020 prefix) is turned into that shape before it is judged, and a number
  -- whose nine digits are all the same is refused as junk.
  p_customer_phone := public.normalize_egyptian_mobile(p_customer_phone);
  if p_customer_phone is null or p_customer_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'A valid Egyptian mobile number is required';
  end if;
  if substr(p_customer_phone, 3) ~ '^(.)\1{8}$' then
    raise exception 'A valid Egyptian mobile number is required';
  end if;
  if p_customer_address is null or char_length(p_customer_address) > 300 then
    raise exception 'Delivery address is required';
  end if;

  -- One number may not flood the board: three open orders in the last hour is the
  -- ceiling. A phone with no open orders is never blocked, and an order that has
  -- been completed or cancelled does not count against it.
  if (
    select count(*)
      from public.orders o
     where o.shop_id = p_shop_id
       and o.customer_phone = p_customer_phone
       and o.status in ('new', 'preparing', 'ready')
       and o.created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many open orders from this number';
  end if;

  if p_customer_location is not null then
    if jsonb_typeof(p_customer_location) <> 'object'
       or (p_customer_location->>'lat') is null
       or (p_customer_location->>'lng') is null
       or (p_customer_location->>'lat')::numeric not between -90 and 90
       or (p_customer_location->>'lng')::numeric not between -180 and 180 then
      raise exception 'Invalid customer location';
    end if;
    location_json := jsonb_build_object(
      'lat', (p_customer_location->>'lat')::numeric,
      'lng', (p_customer_location->>'lng')::numeric
    );
  end if;

  p_payment_method := coalesce(nullif(btrim(p_payment_method), ''), 'cash');
  if p_payment_method not in ('cash', 'vodafone_cash') then
    raise exception 'Unknown payment method';
  end if;
  if p_payment_method = 'cash' and not coalesce(shop_row.delivery_payment_cash, true) then
    raise exception 'Cash is not accepted for delivery';
  end if;
  if p_payment_method = 'vodafone_cash' then
    if not coalesce(shop_row.delivery_payment_vodafone, false)
       or nullif(btrim(shop_row.delivery_vodafone_number), '') is null then
      raise exception 'Vodafone Cash is not available';
    end if;
  end if;

  if location_json is not null then
    -- The pin decides the band: the shop's own point, the guest's point, and the
    -- smallest ring that holds the distance. The area list is only a fallback for a
    -- guest who would not share their place.
    if shop_row.latitude is null or shop_row.longitude is null then
      raise exception 'Delivery location is not set for this shop';
    end if;
    distance_km := 6371 * 2 * asin(sqrt(
      power(sin(radians(((location_json->>'lat')::numeric - shop_row.latitude) / 2)), 2)
      + cos(radians(shop_row.latitude)) * cos(radians((location_json->>'lat')::numeric))
        * power(sin(radians(((location_json->>'lng')::numeric - shop_row.longitude) / 2)), 2)
    ));
    select value into area_row
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where coalesce((a.value->>'active')::boolean, true)
       and coalesce((a.value->>'radius_km')::numeric, 0) > 0
       and distance_km <= (a.value->>'radius_km')::numeric
     order by (a.value->>'radius_km')::numeric asc
     limit 1;
    if area_row is null then
      raise exception 'We do not deliver to this location';
    end if;
  else
    select value into area_row
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where a.value->>'id' = p_area_id
       and coalesce((a.value->>'active')::boolean, true)
     limit 1;
    if area_row is null then
      raise exception 'This area is not covered for delivery';
    end if;
  end if;
  area_fee := coalesce((area_row->>'fee')::numeric, 0);
  -- A pin is priced from the distance it proves. With no pin nothing proves where
  -- the guest is, so the order carries the highest band the shop has: a guest can no
  -- longer pick a cheap ring they are not standing in, and the staff put the right
  -- band on it when they call to confirm. The band they picked is still kept for
  -- them, as the name on the order.
  if location_json is null then
    select greatest(coalesce(max(coalesce((a.value->>'fee')::numeric, 0)), 0), area_fee)
      into area_fee
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where coalesce((a.value->>'active')::boolean, true);
    area_fee := coalesce(area_fee, 0);
  end if;
  if area_fee < 0 then raise exception 'Invalid delivery fee'; end if;

  local_now := now() at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
  dow := extract(dow from local_now)::integer;
  win := coalesce(shop_row.delivery_hours -> dow::text, '{}'::jsonb);
  if coalesce((win->>'closed')::boolean, false) = false
     and win ? 'open' and win ? 'close' then
    open_at := (win->>'open')::time;
    close_at := (win->>'close')::time;
    if close_at > open_at then
      today_ok := local_now::time >= open_at and local_now::time < close_at;
    else
      today_ok := local_now::time >= open_at;
      yesterday_win := coalesce(shop_row.delivery_hours -> (((dow + 6) % 7)::text), '{}'::jsonb);
      if not today_ok
         and coalesce((yesterday_win->>'closed')::boolean, false) = false
         and yesterday_win ? 'open' and yesterday_win ? 'close'
         and (yesterday_win->>'close')::time <= (yesterday_win->>'open')::time then
        today_ok := local_now::time < (yesterday_win->>'close')::time;
      end if;
    end if;
  end if;
  if not today_ok then
    raise exception 'Delivery is closed right now';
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
       and not (public.canonical_size(item_size) = any(coalesce(shop_row.addon_blocked_sizes, array[]::text[])));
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
    subtotal := subtotal + (catalog_row.unit_price + item_addons_total) * item_quantity;
  end loop;

  if subtotal < coalesce(shop_row.delivery_minimum, 0) then
    raise exception 'Order is below the delivery minimum';
  end if;

  loop
    generated_code := 'CD-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    begin
      insert into public.orders (
        shop_id, display_code, status, total_amount, table_session_id, table_number,
        channel, customer_name, customer_phone, customer_address,
        delivery_area, delivery_fee, payment_method, delivery_confirmed, customer_location, delivery_distance_km
      ) values (
        p_shop_id, generated_code, 'new', subtotal + area_fee, null, null,
        'delivery', p_customer_name, p_customer_phone, p_customer_address,
        area_row->>'name', area_fee, p_payment_method, false, location_json, distance_km
      )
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
       and not (public.canonical_size(item_size) = any(coalesce(shop_row.addon_blocked_sizes, array[]::text[])));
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
    'subtotal', subtotal,
    'delivery_fee', area_fee,
    'delivery_area', area_row->>'name',
    'payment_method', p_payment_method,
    'delivery_confirmed', false,
    'customer_location', location_json,
    'distance_km', distance_km,
    'created_at', new_order.created_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text DEFAULT 'cash'::text, p_customer_location jsonb DEFAULT NULL::jsonb, p_requested_for timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  shop_row public.shops;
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
  subtotal numeric(10,2) := 0;
  item_count integer := 0;
  area_row jsonb;
  area_fee numeric(10,2);
  generated_code text;
  local_now timestamp;
  dow integer;
  win jsonb;
  open_at time;
  close_at time;
  today_ok boolean := false;
  yesterday_win jsonb;
  location_json jsonb;
  distance_km numeric;
  local_req timestamp;
  req_dow integer;
  req_win jsonb;
  req_ok boolean := false;
begin
  if nullif(btrim(p_shop_id), '') is null then
    raise exception 'Shop is required';
  end if;
  select * into shop_row from public.shops where id = p_shop_id and is_active;
  if not found then
    raise exception 'Unknown or inactive shop';
  end if;
  if not coalesce(shop_row.delivery_enabled, false) then
    raise exception 'Delivery is closed for this shop';
  end if;

  p_customer_name := nullif(btrim(p_customer_name), '');
  p_customer_phone := nullif(btrim(p_customer_phone), '');
  p_customer_address := nullif(btrim(p_customer_address), '');
  if p_customer_name is null or char_length(p_customer_name) > 80 then
    raise exception 'Customer name is required';
  end if;
  -- The number is stored in one shape: eleven digits starting 010, 011, 012 or 015.
  -- Anything else a phone can send (spaces, dashes, an Arabic-Indic keyboard, a
  -- +20 or 0020 prefix) is turned into that shape before it is judged, and a number
  -- whose nine digits are all the same is refused as junk.
  p_customer_phone := public.normalize_egyptian_mobile(p_customer_phone);
  if p_customer_phone is null or p_customer_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'A valid Egyptian mobile number is required';
  end if;
  if substr(p_customer_phone, 3) ~ '^(.)\1{8}$' then
    raise exception 'A valid Egyptian mobile number is required';
  end if;
  if p_customer_address is null or char_length(p_customer_address) > 300 then
    raise exception 'Delivery address is required';
  end if;

  -- One number may not flood the board: three open orders in the last hour is the
  -- ceiling. A phone with no open orders is never blocked, and an order that has
  -- been completed or cancelled does not count against it.
  if (
    select count(*)
      from public.orders o
     where o.shop_id = p_shop_id
       and o.customer_phone = p_customer_phone
       and o.status in ('new', 'preparing', 'ready')
       and o.created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'Too many open orders from this number';
  end if;

  if p_customer_location is not null then
    if jsonb_typeof(p_customer_location) <> 'object'
       or (p_customer_location->>'lat') is null
       or (p_customer_location->>'lng') is null
       or (p_customer_location->>'lat')::numeric not between -90 and 90
       or (p_customer_location->>'lng')::numeric not between -180 and 180 then
      raise exception 'Invalid customer location';
    end if;
    location_json := jsonb_build_object(
      'lat', (p_customer_location->>'lat')::numeric,
      'lng', (p_customer_location->>'lng')::numeric
    );
  end if;

  p_payment_method := coalesce(nullif(btrim(p_payment_method), ''), 'cash');
  if p_payment_method not in ('cash', 'vodafone_cash') then
    raise exception 'Unknown payment method';
  end if;
  if p_payment_method = 'cash' and not coalesce(shop_row.delivery_payment_cash, true) then
    raise exception 'Cash is not accepted for delivery';
  end if;
  if p_payment_method = 'vodafone_cash' then
    if not coalesce(shop_row.delivery_payment_vodafone, false)
       or nullif(btrim(shop_row.delivery_vodafone_number), '') is null then
      raise exception 'Vodafone Cash is not available';
    end if;
  end if;

  if location_json is not null then
    -- The pin decides the band: the shop's own point, the guest's point, and the
    -- smallest ring that holds the distance. The area list is only a fallback for a
    -- guest who would not share their place.
    if shop_row.latitude is null or shop_row.longitude is null then
      raise exception 'Delivery location is not set for this shop';
    end if;
    distance_km := 6371 * 2 * asin(sqrt(
      power(sin(radians(((location_json->>'lat')::numeric - shop_row.latitude) / 2)), 2)
      + cos(radians(shop_row.latitude)) * cos(radians((location_json->>'lat')::numeric))
        * power(sin(radians(((location_json->>'lng')::numeric - shop_row.longitude) / 2)), 2)
    ));
    select value into area_row
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where coalesce((a.value->>'active')::boolean, true)
       and coalesce((a.value->>'radius_km')::numeric, 0) > 0
       and distance_km <= (a.value->>'radius_km')::numeric
     order by (a.value->>'radius_km')::numeric asc
     limit 1;
    if area_row is null then
      raise exception 'We do not deliver to this location';
    end if;
  else
    select value into area_row
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where a.value->>'id' = p_area_id
       and coalesce((a.value->>'active')::boolean, true)
     limit 1;
    if area_row is null then
      raise exception 'This area is not covered for delivery';
    end if;
  end if;
  area_fee := coalesce((area_row->>'fee')::numeric, 0);
  -- A pin is priced from the distance it proves. With no pin nothing proves where
  -- the guest is, so the order carries the highest band the shop has: a guest can no
  -- longer pick a cheap ring they are not standing in, and the staff put the right
  -- band on it when they call to confirm. The band they picked is still kept for
  -- them, as the name on the order.
  if location_json is null then
    select greatest(coalesce(max(coalesce((a.value->>'fee')::numeric, 0)), 0), area_fee)
      into area_fee
      from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) as a(value)
     where coalesce((a.value->>'active')::boolean, true);
    area_fee := coalesce(area_fee, 0);
  end if;
  if area_fee < 0 then raise exception 'Invalid delivery fee'; end if;

  local_now := now() at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
  dow := extract(dow from local_now)::integer;
  win := coalesce(shop_row.delivery_hours -> dow::text, '{}'::jsonb);
  if coalesce((win->>'closed')::boolean, false) = false
     and win ? 'open' and win ? 'close' then
    open_at := (win->>'open')::time;
    close_at := (win->>'close')::time;
    if close_at > open_at then
      today_ok := local_now::time >= open_at and local_now::time < close_at;
    else
      today_ok := local_now::time >= open_at;
      yesterday_win := coalesce(shop_row.delivery_hours -> (((dow + 6) % 7)::text), '{}'::jsonb);
      if not today_ok
         and coalesce((yesterday_win->>'closed')::boolean, false) = false
         and yesterday_win ? 'open' and yesterday_win ? 'close'
         and (yesterday_win->>'close')::time <= (yesterday_win->>'open')::time then
        today_ok := local_now::time < (yesterday_win->>'close')::time;
      end if;
    end if;
  end if;
  if not today_ok then
    raise exception 'Delivery is closed right now';
  end if;

  -- A time the guest asked for is judged against the shop's own hours on that
  -- day, in the shop's own timezone: a slot the shop is shut for never gets in.
  if p_requested_for is not null then
    if p_requested_for < now() + interval '10 minutes' then
      raise exception 'The requested time is too soon';
    end if;
    if p_requested_for > now() + interval '7 days' then
      raise exception 'The requested time is too far ahead';
    end if;
    local_req := p_requested_for at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
    req_dow := extract(dow from local_req)::integer;
    req_win := coalesce(shop_row.delivery_hours -> req_dow::text, '{}'::jsonb);
    if coalesce((req_win->>'closed')::boolean, false) = false
       and req_win ? 'open' and req_win ? 'close' then
      if (req_win->>'close')::time > (req_win->>'open')::time then
        req_ok := local_req::time >= (req_win->>'open')::time and local_req::time < (req_win->>'close')::time;
      else
        req_ok := local_req::time >= (req_win->>'open')::time or local_req::time < (req_win->>'close')::time;
      end if;
    end if;
    if not req_ok then
      raise exception 'The shop does not deliver at that time';
    end if;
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
       and not (public.canonical_size(item_size) = any(coalesce(shop_row.addon_blocked_sizes, array[]::text[])));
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
    subtotal := subtotal + (catalog_row.unit_price + item_addons_total) * item_quantity;
  end loop;

  if subtotal < coalesce(shop_row.delivery_minimum, 0) then
    raise exception 'Order is below the delivery minimum';
  end if;

  loop
    generated_code := 'CD-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    begin
      insert into public.orders (
        shop_id, display_code, status, total_amount, table_session_id, table_number,
        channel, customer_name, customer_phone, customer_address,
        delivery_area, delivery_fee, payment_method, delivery_confirmed, customer_location, delivery_distance_km, requested_for
      ) values (
        p_shop_id, generated_code, 'new', subtotal + area_fee, null, null,
        'delivery', p_customer_name, p_customer_phone, p_customer_address,
        area_row->>'name', area_fee, p_payment_method, false, location_json, distance_km, p_requested_for
      )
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
       and not (public.canonical_size(item_size) = any(coalesce(shop_row.addon_blocked_sizes, array[]::text[])));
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
    'subtotal', subtotal,
    'delivery_fee', area_fee,
    'delivery_area', area_row->>'name',
    'payment_method', p_payment_method,
    'delivery_confirmed', false,
    'customer_location', location_json,
    'distance_km', distance_km,
    'requested_for', p_requested_for,
    'created_at', new_order.created_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_delete_shop(p_shop_id text, p_confirm text)
 RETURNS TABLE(shop_id text, name_ar text, deleted_products integer, deleted_categories integer, deleted_addons integer, deleted_staff integer, deleted_orders integer, deleted_order_items integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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

CREATE OR REPLACE FUNCTION public.platform_keepalive()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'net'
AS $function$
declare
  v_key constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJrenBtaXNsbGxuanV4bGd0Ym9kIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyMjY1ODcsImV4cCI6MjEwNDgwMjU4N30.QCfN1nWlCQErHTD-88U9yrqTDQ9awoYnvq8HqZSg9Hg';
  v_slug text;
  v_name text;
  v_request bigint;
begin
  -- a real read inside the database
  select s.id, s.name_ar into v_slug, v_name from public.shops s order by s.id limit 1;

  if v_slug is null then
    return jsonb_build_object('skipped', 'no shops');
  end if;

  -- and a real request to the project's API, which is what the pause check looks at
  select net.http_post(
    url := 'https://bkzpmislllnjuxlgtbod.supabase.co/rest/v1/rpc/get_shop_by_slug',
    body := jsonb_build_object('p_slug', v_slug),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 5000
  ) into v_request;

  return jsonb_build_object('request_id', v_request, 'shop', v_slug, 'shop_name', v_name);
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_mark_shop_paid(p_shop_id text, p_paid_on date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_previous_status text;
  v_previous_due date;
  v_paid date := coalesce(p_paid_on, (now() at time zone 'Africa/Cairo')::date);
  v_next date;
  v_email text;
begin
  perform public.assert_platform_admin();

  select s.subscription_status, s.subscription_due_on
    into v_previous_status, v_previous_due
    from public.shops s
   where s.id = p_shop_id
     for update;

  if v_previous_status is null then
    raise exception 'shop_not_found';
  end if;

  -- a payment never shortens a period that is still running: the new month starts from
  -- whichever is later, the date it was paid or the due date the shop already had
  v_next := public.shop_next_due_date(greatest(coalesce(v_previous_due, v_paid), v_paid));

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = 'active',
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = null,
         subscription_due_on = v_next
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on)
  values
    (p_shop_id, 'active', v_previous_status, null, auth.uid(), v_email, 'payment', v_next);

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', 'active',
    'previous_status', v_previous_status,
    'previous_due_on', v_previous_due,
    'paid_on', v_paid,
    'due_on', v_next,
    'changed_by_email', v_email
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_overview()
 RETURNS TABLE(shop_id text, name_ar text, name_en text, owner_emails text, staff_count integer, catalog_count integer, orders_today integer, revenue_today numeric, last_order_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  perform public.assert_platform_admin();

  return query
    select
      s.id,
      s.name_ar,
      coalesce(nullif(s.name_en, ''), s.name_ar),
      (select string_agg(u.email, ', ' order by u.email)
         from public.shop_members m join auth.users u on u.id = m.user_id
        where m.shop_id = s.id and m.role = 'owner'),
      (select count(*)::int from public.shop_members m where m.shop_id = s.id),
      (select count(*)::int from public.menu_catalog c where c.shop_id = s.id),
      (select count(*)::int from public.orders o
        where o.shop_id = s.id
          and public.order_is_settled(o.status, o.channel)
          and o.created_at >= (date_trunc('day', (now() at time zone 'Africa/Cairo') - interval '6 hours') + interval '6 hours') at time zone 'Africa/Cairo'),
      (select coalesce(sum(o.total_amount), 0) from public.orders o
        where o.shop_id = s.id
          and public.order_is_settled(o.status, o.channel)
          and o.created_at >= (date_trunc('day', (now() at time zone 'Africa/Cairo') - interval '6 hours') + interval '6 hours') at time zone 'Africa/Cairo'),
      (select max(o.created_at) from public.orders o where o.shop_id = s.id)
    from public.shops s
    order by s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_revoke_sessions(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  perform public.assert_platform_admin();
  if p_user_id is null then raise exception 'User is required'; end if;
  delete from auth.refresh_tokens where user_id = p_user_id::text;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_save_shop_poster_layout(p_shop_id text, p_layout jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.assert_platform_admin();
  if p_layout is not null and jsonb_typeof(p_layout) <> 'object' then
    raise exception 'Layout must be an object';
  end if;
  update public.shops set poster_layout = p_layout where id = p_shop_id;
  if not found then
    raise exception 'Shop not found';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_set_shop_subscription(p_shop_id text, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_previous text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_email text;
begin
  perform public.assert_platform_admin();

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'bad_status' using hint = 'active or suspended';
  end if;

  select s.subscription_status into v_previous
    from public.shops s where s.id = p_shop_id
    for update;

  if v_previous is null then
    raise exception 'shop_not_found';
  end if;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = p_status,
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = v_note
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email, reason)
  values
    (p_shop_id, p_status, v_previous, v_note, auth.uid(), v_email, 'manual');

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', p_status,
    'previous_status', v_previous,
    'changed_at', now(),
    'changed_by_email', v_email
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_set_shop_theme(p_shop_id text, p_brand_color text DEFAULT NULL::text, p_logo_url text DEFAULT NULL::text, p_cover_url text DEFAULT NULL::text, p_theme_overrides jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_color text := nullif(btrim(coalesce(p_brand_color, '')), '');
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');
  v_over jsonb := nullif(p_theme_overrides, '{}'::jsonb);
  v_exists text;
  v_bad text;
begin
  perform public.assert_platform_admin();

  if v_color is not null and v_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'bad_color' using hint = '#RRGGBB';
  end if;
  if v_logo is not null and v_logo not like 'https://%' then
    raise exception 'bad_logo_url' using hint = 'https only';
  end if;
  if v_cover is not null and v_cover not like 'https://%' then
    raise exception 'bad_cover_url' using hint = 'https only';
  end if;

  -- every override must be a token the menu actually reads, with a real colour on it
  if v_over is not null then
    if jsonb_typeof(v_over) <> 'object' then
      raise exception 'bad_theme_overrides' using hint = 'json object of token -> #RRGGBB';
    end if;
    select e.key into v_bad
      from jsonb_each(v_over) as e
     where e.key not in (
             'brand-29', 'brand-17', 'brand-94', 'brand-82',
             'ink', 'accent', 'accent-74', 'paper', 'line', 'frame'
           )
        or jsonb_typeof(e.value) <> 'string'
        or (e.value #>> '{}') !~ '^#[0-9A-Fa-f]{6}$'
     limit 1;
    if v_bad is not null then
      raise exception 'bad_theme_override:%', v_bad using hint = 'known token -> #RRGGBB';
    end if;
    v_over := lower(v_over::text)::jsonb;
  end if;

  select s.id into v_exists from public.shops s where s.id = p_shop_id for update;
  if v_exists is null then
    raise exception 'shop_not_found';
  end if;

  update public.shops
     set brand_color = lower(v_color),
         logo_url = v_logo,
         cover_url = v_cover,
         theme_overrides = v_over,
         updated_at = now()
   where id = p_shop_id;

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'brand_color', lower(v_color),
    'logo_url', v_logo,
    'cover_url', v_cover,
    'theme_overrides', v_over
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_shop_details(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  perform public.assert_platform_admin();

  select jsonb_build_object(
    'id', s.id,
    'name_ar', s.name_ar,
    'name_en', s.name_en,
    'description', s.description,
    'description_en', s.description_en,
    'address', s.address,
    'address_en', s.address_en,
    'phone', s.phone,
    'whatsapp', s.whatsapp,
    'map_url', s.map_url,
    'timezone', s.timezone,
    'currency', s.currency,
    'currency_label', s.currency_label,
    'latitude', s.latitude,
    'longitude', s.longitude,
    'is_active', s.is_active
  )
  into result
  from public.shops as s
  where s.id = p_shop_id;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_shop_impact(p_shop_id text)
 RETURNS TABLE(shop_id text, name_ar text, products integer, categories integer, addons integer, staff integer, orders integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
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

CREATE OR REPLACE FUNCTION public.platform_shop_poster_layout(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_layout jsonb;
begin
  perform public.assert_platform_admin();
  select s.poster_layout into v_layout from public.shops s where s.id = p_shop_id;
  if not found then
    raise exception 'Shop not found';
  end if;
  return v_layout;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_shop_stats(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  perform public.assert_platform_admin();

  select jsonb_build_object(
    'shop_id', p_shop_id,
    'orders_total', count(*) filter (where public.order_is_settled(o.status, o.channel)),
    'revenue_total', coalesce(sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)), 0),
    'orders_30d', count(*) filter (where public.order_is_settled(o.status, o.channel) and o.created_at >= now() - interval '30 days'),
    'revenue_30d', coalesce(sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel) and o.created_at >= now() - interval '30 days'), 0),
    'avg_order_30d', coalesce(round(avg(o.total_amount) filter (where public.order_is_settled(o.status, o.channel) and o.created_at >= now() - interval '30 days'), 2), 0),
    'first_order_at', min(o.created_at),
    'last_order_at', max(o.created_at),
    'by_status', coalesce((
      select jsonb_object_agg(s.status, s.n)
      from (select o2.status, count(*) n from public.orders o2 where o2.shop_id = p_shop_id group by o2.status) s
    ), '{}'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'orders', coalesce(t.n, 0), 'revenue', coalesce(t.revenue, 0)) order by d.day)
      from (
        select to_char((date_trunc('day', (now() - interval '6 hours') at time zone 'Africa/Cairo') - (g || ' days')::interval), 'YYYY-MM-DD') as day
        from generate_series(0, 29) as g
      ) d
      left join (
        select to_char((o3.created_at - interval '6 hours') at time zone 'Africa/Cairo', 'YYYY-MM-DD') as day, count(*) n, sum(o3.total_amount) filter (where public.order_is_settled(o3.status, o3.channel)) revenue
        from public.orders o3
        where o3.shop_id = p_shop_id and o3.created_at >= now() - interval '31 days'
        group by 1
      ) t on t.day = d.day
    ), '[]'::jsonb),
    'by_hour', coalesce((
      select jsonb_agg(jsonb_build_object('hour', h.hour, 'orders', h.n) order by h.hour)
      from (
        select extract(hour from o4.created_at at time zone 'Africa/Cairo')::int as hour, count(*) n
        from public.orders o4
        where o4.shop_id = p_shop_id and o4.created_at >= now() - interval '30 days'
        group by 1
      ) h
    ), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', p.product_id, 'name', p.name, 'quantity', p.qty, 'revenue', p.revenue) order by p.qty desc)
      from (
        select i.product_id,
               max(i.product_name_snapshot) as name,
               sum(i.quantity) as qty,
               sum(i.subtotal) as revenue
        from public.order_items i
        join public.orders o5 on o5.id = i.order_id
        where o5.shop_id = p_shop_id and o5.created_at >= now() - interval '30 days'
        group by i.product_id
        order by sum(i.quantity) desc
        limit 8
      ) p
    ), '[]'::jsonb)
  )
  into result
  from public.orders o
  where o.shop_id = p_shop_id;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_shop_subscription_history(p_shop_id text)
 RETURNS TABLE(status text, previous_status text, note text, changed_by_email text, changed_at timestamp with time zone, reason text, due_on date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  perform public.assert_platform_admin();

  return query
    select e.status, e.previous_status, e.note, e.changed_by_email, e.changed_at, e.reason, e.due_on
      from public.shop_subscription_events e
     where e.shop_id = p_shop_id
     order by e.changed_at desc, e.id desc
     limit 50;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_shop_subscription_state()
 RETURNS TABLE(shop_id text, status text, changed_at timestamp with time zone, changed_by_email text, note text, due_on date, grace_days integer, last_reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id,
           s.subscription_status,
           s.subscription_changed_at,
           (select u.email::text from auth.users u where u.id = s.subscription_changed_by),
           s.subscription_note,
           s.subscription_due_on,
           s.subscription_grace_days,
           (select e.reason from public.shop_subscription_events e
             where e.shop_id = s.id order by e.changed_at desc, e.id desc limit 1)
      from public.shops s
     order by s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_shop_theme_state()
 RETURNS TABLE(shop_id text, brand_color text, logo_url text, cover_url text, theme_overrides jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id, s.brand_color, s.logo_url, s.cover_url, s.theme_overrides
      from public.shops s
     order by s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_today timestamptz := (date_trunc('day', (now() at time zone 'Africa/Cairo') - interval '6 hours') + interval '6 hours') at time zone 'Africa/Cairo';
  v_7d timestamptz := v_today - interval '6 days';
  v_30d timestamptz := v_today - interval '29 days';
  v_out jsonb;
begin
  perform public.assert_platform_admin();

  select jsonb_build_object(
    'generated_at', now(),

    -- the platform itself
    'shops', (select count(*)::int from public.shops),
    'shops_active', (select count(*)::int from public.shops s where s.is_active),
    'shops_new_30d', (select count(*)::int from public.shops s where s.created_at >= v_30d),
    'staff', (select count(*)::int from public.shop_members),
    'catalog_rows', (select count(*)::int from public.menu_catalog),
    'categories', (select count(*)::int from public.menu_categories),
    'addons', (select count(*)::int from public.menu_addons),

    -- orders and money, per window
    'orders_today', (select count(*)::int from public.orders o where o.created_at >= v_today and public.order_is_settled(o.status, o.channel)),
    'revenue_today', (select coalesce(sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)), 0) from public.orders o where o.created_at >= v_today),
    'orders_7d', (select count(*)::int from public.orders o where o.created_at >= v_7d and public.order_is_settled(o.status, o.channel)),
    'revenue_7d', (select coalesce(sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)), 0) from public.orders o where o.created_at >= v_7d),
    'orders_30d', (select count(*)::int from public.orders o where o.created_at >= v_30d and public.order_is_settled(o.status, o.channel)),
    'revenue_30d', (select coalesce(sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)), 0) from public.orders o where o.created_at >= v_30d),
    'orders_all', (select count(*)::int from public.orders o where public.order_is_settled(o.status, o.channel)),
    'revenue_all', (select coalesce(sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)), 0) from public.orders o),
    'avg_order_30d', (
      select case when count(*) = 0 then 0 else round(avg(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)), 2) end
      from public.orders o where o.created_at >= v_30d
    ),
    'last_order_at', (select max(o.created_at) from public.orders o),

    -- where today's orders stand right now
    'status_today', (
      select jsonb_build_object(
        'new', count(*) filter (where o.status = 'new'),
        'preparing', count(*) filter (where o.status = 'preparing'),
        'ready', count(*) filter (where o.status = 'ready'),
        'completed', count(*) filter (where o.status = 'completed')
      )
      from public.orders o where o.created_at >= v_today
    ),

    -- the last seven days, one entry per day, gaps filled with zero
    'daily', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object('day', (d.day at time zone 'Africa/Cairo')::date, 'orders', coalesce(t.n, 0), 'revenue', coalesce(t.r, 0))
          order by d.day
        ),
        '[]'::jsonb
      )
      from generate_series(v_7d, v_today, interval '1 day') as d(day)
      left join (
        select ((o.created_at - interval '6 hours') at time zone 'Africa/Cairo')::date as day,
               count(*)::int as n,
               sum(o.total_amount) filter (where public.order_is_settled(o.status, o.channel)) as r
        from public.orders o
        where o.created_at >= v_7d
        group by 1
      ) t on t.day = (d.day at time zone 'Africa/Cairo')::date
    ),

    -- the busiest shop in the last 30 days, by order count
    'top_shop_30d', (
      select jsonb_build_object('shop_id', o.shop_id, 'name_ar', s.name_ar, 'orders', count(*) filter (where public.order_is_settled(o.status, o.channel))::int)
      from public.orders o join public.shops s on s.id = o.shop_id
      where o.created_at >= v_30d
      group by o.shop_id, s.name_ar
      order by count(*) desc, o.shop_id
      limit 1
    )
  ) into v_out;

  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_update_shop(p_shop_id text, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  allowed text[] := array[
    'name_ar','name_en','description','description_en',
    'address','address_en','phone','whatsapp','map_url',
    'timezone','currency','currency_label','latitude','longitude'
  ];
  bad text;
begin
  perform public.assert_platform_admin();

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'patch must be an object';
  end if;

  select key into bad from jsonb_object_keys(p_patch) as key
   where not (key = any(allowed))
   limit 1;
  if bad is not null then
    raise exception 'field not editable: %', bad;
  end if;

  if p_patch ? 'name_ar' and coalesce(btrim(p_patch->>'name_ar'), '') = '' then
    raise exception 'the Arabic shop name cannot be empty';
  end if;

  if (p_patch ? 'timezone' and coalesce(btrim(p_patch->>'timezone'), '') = '')
     or (p_patch ? 'currency' and coalesce(btrim(p_patch->>'currency'), '') = '')
     or (p_patch ? 'currency_label' and coalesce(btrim(p_patch->>'currency_label'), '') = '') then
    raise exception 'the timezone, currency and currency label cannot be empty';
  end if;

  if (p_patch ? 'latitude' and coalesce(btrim(p_patch->>'latitude'), '') <> ''
      and (p_patch->>'latitude') !~ '^-?[0-9]+([.][0-9]+)?$')
     or (p_patch ? 'longitude' and coalesce(btrim(p_patch->>'longitude'), '') <> ''
      and (p_patch->>'longitude') !~ '^-?[0-9]+([.][0-9]+)?$') then
    raise exception 'latitude and longitude must be numbers';
  end if;

  if not exists (select 1 from public.shops as s0 where s0.id = p_shop_id) then
    raise exception 'shop not found: %', p_shop_id;
  end if;

  update public.shops as s
     set name_ar        = case when p_patch ? 'name_ar'        then nullif(btrim(p_patch->>'name_ar'), '')        else s.name_ar end,
         name_en        = case when p_patch ? 'name_en'        then nullif(btrim(p_patch->>'name_en'), '')        else s.name_en end,
         description    = case when p_patch ? 'description'    then nullif(btrim(p_patch->>'description'), '')    else s.description end,
         description_en = case when p_patch ? 'description_en' then nullif(btrim(p_patch->>'description_en'), '') else s.description_en end,
         address        = case when p_patch ? 'address'        then nullif(btrim(p_patch->>'address'), '')        else s.address end,
         address_en     = case when p_patch ? 'address_en'     then nullif(btrim(p_patch->>'address_en'), '')     else s.address_en end,
         phone          = case when p_patch ? 'phone'          then nullif(btrim(p_patch->>'phone'), '')          else s.phone end,
         whatsapp       = case when p_patch ? 'whatsapp'       then nullif(btrim(p_patch->>'whatsapp'), '')       else s.whatsapp end,
         map_url        = case when p_patch ? 'map_url'        then nullif(btrim(p_patch->>'map_url'), '')        else s.map_url end,
         timezone       = case when p_patch ? 'timezone'       then nullif(btrim(p_patch->>'timezone'), '')       else s.timezone end,
         currency       = case when p_patch ? 'currency'       then nullif(btrim(p_patch->>'currency'), '')       else s.currency end,
         currency_label = case when p_patch ? 'currency_label' then nullif(btrim(p_patch->>'currency_label'), '') else s.currency_label end,
         latitude       = case when p_patch ? 'latitude'       then nullif(btrim(p_patch->>'latitude'), '')::numeric else s.latitude end,
         longitude      = case when p_patch ? 'longitude'      then nullif(btrim(p_patch->>'longitude'), '')::numeric else s.longitude end,
         updated_at     = now()
   where s.id = p_shop_id;

  return public.platform_shop_details(p_shop_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.public_delivery_settings(p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  shop_row public.shops%rowtype;
  local_now timestamp;
  dow integer;
  win jsonb;
  yesterday_win jsonb;
  today_ok boolean := false;
  open_areas jsonb := '[]'::jsonb;
  area jsonb;
begin
  select * into shop_row from public.shops s where s.id = p_shop_id;
  if shop_row.id is null then raise exception 'Unknown shop'; end if;
  if not coalesce(shop_row.delivery_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;

  for area in select value from jsonb_array_elements(coalesce(shop_row.delivery_areas, '[]'::jsonb)) loop
    if coalesce((area->>'active')::boolean, true) then
      open_areas := open_areas || jsonb_build_array(jsonb_build_object(
        'id', area->>'id', 'name', area->>'name', 'fee', coalesce((area->>'fee')::numeric, 0),
        'radius_km', nullif(area->>'radius_km', '')::numeric));
    end if;
  end loop;

  local_now := now() at time zone coalesce(nullif(btrim(shop_row.timezone), ''), 'Africa/Cairo');
  dow := extract(dow from local_now)::integer;
  win := coalesce(shop_row.delivery_hours -> dow::text, '{}'::jsonb);
  if coalesce((win->>'closed')::boolean, false) = false
     and win ? 'open' and win ? 'close' then
    if (win->>'close')::time > (win->>'open')::time then
      today_ok := local_now::time >= (win->>'open')::time and local_now::time < (win->>'close')::time;
    else
      today_ok := local_now::time >= (win->>'open')::time;
      yesterday_win := coalesce(shop_row.delivery_hours -> (((dow + 6) % 7)::text), '{}'::jsonb);
      if not today_ok
         and coalesce((yesterday_win->>'closed')::boolean, false) = false
         and yesterday_win ? 'open' and yesterday_win ? 'close'
         and (yesterday_win->>'close')::time <= (yesterday_win->>'open')::time then
        today_ok := local_now::time < (yesterday_win->>'close')::time;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'enabled', true,
    'name', coalesce(shop_row.delivery_name, 'دليفري'),
    'minimum', coalesce(shop_row.delivery_minimum, 0),
    'hours', coalesce(shop_row.delivery_hours, '{}'::jsonb),
    'areas', open_areas,
    'payment_cash', coalesce(shop_row.delivery_payment_cash, true),
    'payment_vodafone', coalesce(shop_row.delivery_payment_vodafone, false),
    'vodafone_number', coalesce(shop_row.delivery_vodafone_number, ''),
    'estimate', coalesce(shop_row.delivery_estimate, ''),
    'latitude', shop_row.latitude,
    'longitude', shop_row.longitude,
    'today', jsonb_build_object('day', dow, 'window', win, 'open_now', today_ok)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.public_delivery_tracking(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare result jsonb;
begin
  select jsonb_build_object(
    'id', o.id,
    'display_code', o.display_code,
    'status', o.status,
    'delivery_confirmed', coalesce(o.delivery_confirmed, true),
    'customer_name', o.customer_name,
    -- A tracking link is shareable, so the number it shows is masked: the guest
    -- still recognises their own order by the last four digits, and the full
    -- number stays on the staff side, where the call is made.
    'customer_phone', case
      when o.customer_phone is null then null
      when char_length(o.customer_phone) >= 8 then left(o.customer_phone, 3) || '****' || right(o.customer_phone, 4)
      else '****' || right(o.customer_phone, 4)
    end,
    'customer_address', o.customer_address,
    'customer_location', o.customer_location,
    'delivery_distance_km', o.delivery_distance_km,
    'delivery_area', o.delivery_area,
    'delivery_fee', o.delivery_fee,
    'requested_for', o.requested_for,
    'payment_method', o.payment_method,
    'total_amount', o.total_amount,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'shop', jsonb_build_object('id', s.id, 'name_ar', s.name_ar, 'name_en', s.name_en, 'phone', s.phone)
  )
  into result
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.public_token = p_token
    and o.channel = 'delivery'
    and o.created_at >= now() - interval '48 hours';
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.push_claim_order(p_secret text, p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_first integer := 0;
  v_row record;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  if p_order_id is null then return null; end if;

  select o.display_code, o.total_amount, o.shop_id, o.channel, o.table_number
    into v_row
    from public.orders o
   where o.id = p_order_id;
  if v_row is null then return null; end if;

  insert into public.push_deliveries (order_id) values (p_order_id)
  on conflict (order_id) do nothing;
  get diagnostics v_first = row_count;

  return jsonb_build_object(
    'first', v_first > 0,
    'code', v_row.display_code,
    'total', v_row.total_amount,
    'shop_id', v_row.shop_id,
    'channel', v_row.channel,
    'table_number', v_row.table_number
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.push_prune_endpoint(p_secret text, p_endpoint text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if not public.push_secret_ok(p_secret) then return; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$function$;

CREATE OR REPLACE FUNCTION public.push_secret_ok(p_secret text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select exists (select 1 from public.push_config c where c.id and c.webhook_secret = p_secret);
$function$;

CREATE OR REPLACE FUNCTION public.push_subscriptions_for_shop(p_secret text, p_shop_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_out jsonb;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into v_out
    from public.push_subscriptions s
   where s.shop_id = p_shop_id;
  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.push_vapid(p_secret text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_row record;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  select c.vapid_public_key, c.vapid_private_key into v_row from public.push_config c where c.id;
  return jsonb_build_object('public_key', v_row.vapid_public_key, 'private_key', v_row.vapid_private_key);
end;
$function$;

CREATE OR REPLACE FUNCTION public.recalc_order_total()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  affected_order_id uuid := coalesce(new.order_id, old.order_id);
begin
  -- The delivery fee is part of what the guest pays, so the order total is the
  -- items plus that fee. A table order carries no fee and coalesce leaves it alone.
  update public.orders o
     set total_amount = coalesce((select sum(subtotal) from public.order_items where order_id = affected_order_id), 0)
                        + coalesce(o.delivery_fee, 0)
   where o.id = affected_order_id;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_order(p_order_id uuid, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  changed public.orders;
  reason text;
  order_shop text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select o.shop_id into order_shop from public.orders o where o.id = p_order_id;
  if order_shop is null then
    raise exception 'Order not found';
  end if;

  -- The shop's owner or admin, or the platform owner inside any shop.
  perform public.assert_shop_member(order_shop, array['owner','admin']);

  reason := nullif(btrim(coalesce(p_reason, '')), '');
  if not p_approve and reason is null then
    raise exception 'A reason is required to cancel';
  end if;

  update public.orders o
     set status = case when p_approve then 'preparing' else 'cancelled' end,
         -- Approving is the confirmation: the owner has seen the address and the
         -- fee, so the order may reach the kitchen. Without this, a real delivery
         -- order arrives unconfirmed and the confirm button was refused by the
         -- delivery gate.
         delivery_confirmed = case when p_approve then true else o.delivery_confirmed end,
         reviewed_at = now(),
         cancel_reason = case when p_approve then null else reason end,
         cancelled_at = case when p_approve then null else now() end,
         updated_at = now()
   where o.id = p_order_id
     and o.channel = 'delivery'
     and o.status = 'new';

  if not found then
    raise exception 'This order is not waiting for review';
  end if;

  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_driver_link(p_order_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  o public.orders;
  n integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then
    raise exception 'Order not found';
  end if;
  perform public.assert_shop_member(o.shop_id, array['owner', 'admin']);

  update public.order_driver_links
     set revoked_at = now(), revoked_by = auth.uid(), closed_at = now()
   where order_id = o.id and revoked_at is null and closed_at is null;
  get diagnostics n = row_count;
  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.shop_create(p_shop_id text, p_name_ar text, p_name_en text, p_phone text, p_address text, p_copy_from text, p_owner_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_shop   text := lower(btrim(coalesce(p_shop_id, '')));
  v_from   text := nullif(btrim(coalesce(p_copy_from, '')), '');
  v_uid    uuid;
  v_conf   timestamptz;
  n_cat    int := 0;
  n_prod   int := 0;
  n_add    int := 0;
begin
  perform public.assert_platform_admin();

  if v_shop !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'Shop id must be 2-40 characters: lowercase letters, digits and dashes only (got "%")', p_shop_id;
  end if;

  if exists (select 1 from public.shops s where s.id = v_shop) then
    raise exception 'A shop with id "%" already exists', v_shop;
  end if;

  if nullif(btrim(p_name_ar), '') is null then
    raise exception 'The Arabic name is required';
  end if;

  if v_from is not null and not exists (select 1 from public.shops s where s.id = v_from) then
    raise exception 'Source shop "%" does not exist', v_from;
  end if;

  select u.id, u.email_confirmed_at into v_uid, v_conf
  from auth.users u
  where lower(u.email) = lower(btrim(coalesce(p_owner_email, '')));

  if v_uid is null then
    raise exception 'There is no login with the email "%" yet', coalesce(btrim(p_owner_email), '');
  end if;

  if v_conf is null then
    raise exception 'That login has not confirmed its email yet, so it cannot sign in';
  end if;

  insert into public.shops (id, name_ar, name_en, phone, address, description)
  values (v_shop, btrim(p_name_ar), nullif(btrim(p_name_en), ''), nullif(btrim(p_phone), ''),
          nullif(btrim(p_address), ''),
          'المنيو الرقمي الرسمي لـ ' || coalesce(nullif(btrim(p_name_en), ''), btrim(p_name_ar)));

  insert into public.shop_members (shop_id, user_id, role)
  values (v_shop, v_uid, 'owner')
  on conflict (shop_id, user_id) do update set role = 'owner';

  if v_from is not null then
    insert into public.menu_categories (shop_id, id, name, image_url, sort_order, is_active)
    select v_shop, id, name, image_url, sort_order, is_active
    from public.menu_categories where shop_id = v_from;
    get diagnostics n_cat = row_count;

    insert into public.menu_catalog (shop_id, product_id, product_name, size, unit_price, ingredients,
      category_id, category_name, subcategory_id, subcategory_name, product_sort_order,
      size_sort_order, is_active, product_is_active, seasonal_price)
    select v_shop, product_id, product_name, size, unit_price, ingredients,
      category_id, category_name, subcategory_id, subcategory_name, product_sort_order,
      size_sort_order, is_active, product_is_active, seasonal_price
    from public.menu_catalog where shop_id = v_from;
    get diagnostics n_prod = row_count;

    insert into public.menu_addons (shop_id, id, name, price, is_active, sort_order)
    select v_shop, id, name, price, is_active, sort_order
    from public.menu_addons where shop_id = v_from;
    get diagnostics n_add = row_count;
  end if;

  return jsonb_build_object(
    'shop_id', v_shop,
    'owner_email', (select u.email from auth.users u where u.id = v_uid),
    'members', 1,
    'categories', n_cat,
    'products', n_prod,
    'addons', n_add
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.shop_next_due_date(p_from date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select (p_from + interval '1 month')::date;
$function$;

CREATE OR REPLACE FUNCTION public.shop_subscription_suspend_overdue()
 RETURNS TABLE(shop_id text, due_on date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  r record;
begin
  for r in
    select s.id, s.subscription_due_on
      from public.shops s
     where s.subscription_status = 'active'
       and s.subscription_due_on is not null
       -- the whole due day and every grace day stay open: due on the 15th with one day of
       -- grace means the shop runs through the 16th and is suspended on the 17th
       and s.subscription_due_on + coalesce(s.subscription_grace_days, 0) < v_today
     for update
  loop
    update public.shops
       set subscription_status = 'suspended',
           subscription_changed_at = now(),
           subscription_changed_by = null,
           subscription_note = null
     where id = r.id;

    insert into public.shop_subscription_events
      (shop_id, status, previous_status, note, changed_by, changed_by_email, reason, due_on)
    values
      (r.id, 'suspended', 'active', null, null, null, 'auto_due', r.subscription_due_on);

    shop_id := r.id;
    due_on := r.subscription_due_on;
    return next;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_add(p_shop_id text, p_email text, p_role text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_uid      uuid;
  v_confirmed timestamptz;
  v_member   text;
  v_admin    boolean;
begin
  v_admin := exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
  if not v_admin then
    perform public.assert_shop_member(p_shop_id, array['owner']);
  end if;

  if p_role is null or p_role not in ('owner', 'admin', 'barista') then
    raise exception 'Role "%" is not allowed (owner, admin or barista)', p_role;
  end if;

  if nullif(btrim(p_email), '') is null then
    raise exception 'Enter the email of the person you want to add';
  end if;

  select u.id, u.email_confirmed_at into v_uid, v_confirmed
  from auth.users u
  where lower(u.email) = lower(btrim(p_email));

  if v_uid is null then
    raise exception 'There is no login with the email "%" yet', btrim(p_email);
  end if;

  if v_confirmed is null then
    raise exception 'That login has not confirmed its email yet, so it cannot sign in';
  end if;

  select m.role into v_member
  from public.shop_members m
  where m.shop_id = p_shop_id and m.user_id = v_uid;

  if v_member is not null then
    update public.shop_members m
    set role = p_role
    where m.shop_id = p_shop_id and m.user_id = v_uid;
    return v_uid;
  end if;

  insert into public.shop_members (shop_id, user_id, role)
  values (p_shop_id, v_uid, p_role);

  return v_uid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_confirm_delivery_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare target public.orders;
begin
  -- Nobody anonymous gets to ask whether an order id exists: the login is checked
  -- before the lookup, so the only answer an outsider ever gets is this one.
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select * into target from public.orders o where o.id = p_order_id;
  if target.id is null then raise exception 'Order not found'; end if;
  perform public.assert_shop_member(target.shop_id, array['owner','admin','barista']);
  if target.channel <> 'delivery' then raise exception 'Not a delivery order'; end if;
  update public.orders
     set delivery_confirmed = true, updated_at = now()
   where id = p_order_id
   returning * into target;
  return jsonb_build_object(
    'id', target.id,
    'status', target.status,
    'delivery_confirmed', target.delivery_confirmed,
    'updated_at', target.updated_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_list(p_shop_id text)
 RETURNS TABLE(user_id uuid, email text, role text, member_since timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  return query
    select m.user_id, u.email::text, m.role, m.created_at
    from public.shop_members m
    left join auth.users u on u.id = m.user_id
    where m.shop_id = p_shop_id
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.email;
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_open_table(p_shop_id text, p_table_number integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  existing public.table_sessions;
  created public.table_sessions;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

  if not exists (
    select 1 from public.shop_tables t
     where t.shop_id = p_shop_id and t.table_number = p_table_number
  ) then
    raise exception 'Unknown table';
  end if;

  select * into existing
    from public.table_sessions s
   where s.shop_id = p_shop_id and s.table_number = p_table_number and s.status = 'open'
   limit 1;

  if found then
    return jsonb_build_object(
      'table_number', p_table_number, 'session_id', existing.id,
      'opened_at', existing.opened_at, 'already_open', true
    );
  end if;

  begin
    insert into public.table_sessions (shop_id, table_number)
    values (p_shop_id, p_table_number)
    returning * into created;
  exception when unique_violation then
    select * into created
      from public.table_sessions s
     where s.shop_id = p_shop_id and s.table_number = p_table_number and s.status = 'open'
     limit 1;
  end;

  return jsonb_build_object(
    'table_number', p_table_number, 'session_id', created.id,
    'opened_at', created.opened_at, 'already_open', false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_remove(p_shop_id text, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_current text;
  v_owners  int;
begin
  perform public.assert_shop_member(p_shop_id, array['owner']);

  select m.role into v_current
  from public.shop_members m
  where m.shop_id = p_shop_id and m.user_id = p_user_id;

  if v_current is null then
    raise exception 'This person is not a member of this shop';
  end if;

  if v_current = 'owner' then
    select count(*) into v_owners from public.shop_members m
    where m.shop_id = p_shop_id and m.role = 'owner';
    if v_owners <= 1 then
      raise exception 'A shop must keep at least one owner';
    end if;
  end if;

  delete from public.shop_members m
  where m.shop_id = p_shop_id and m.user_id = p_user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.staff_set_role(p_shop_id text, p_user_id uuid, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_current text;
  v_owners  int;
begin
  perform public.assert_shop_member(p_shop_id, array['owner']);

  if p_role is null or p_role not in ('owner', 'admin', 'barista') then
    raise exception 'Role "%" is not allowed (owner, admin or barista)', p_role;
  end if;

  select m.role into v_current
  from public.shop_members m
  where m.shop_id = p_shop_id and m.user_id = p_user_id;

  if v_current is null then
    raise exception 'This person is not a member of this shop';
  end if;

  if v_current = 'owner' and p_role <> 'owner' then
    select count(*) into v_owners from public.shop_members m
    where m.shop_id = p_shop_id and m.role = 'owner';
    if v_owners <= 1 then
      raise exception 'A shop must keep at least one owner';
    end if;
  end if;

  update public.shop_members m
  set role = p_role
  where m.shop_id = p_shop_id and m.user_id = p_user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.table_session_status(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  s public.table_sessions;
begin
  select * into s from public.table_sessions where id = p_session_id;
  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;
  return jsonb_build_object(
    'status', s.status, 'shop_id', s.shop_id,
    'table_number', s.table_number, 'opened_at', s.opened_at, 'closed_at', s.closed_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_catalog_price(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text DEFAULT 'alharam'::text)
 RETURNS menu_catalog
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare updated_row public.menu_catalog;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  if nullif(btrim(p_shop_id), '') is null then raise exception 'Shop is required'; end if;
  if nullif(trim(p_product_id), '') is null or nullif(trim(p_size), '') is null then raise exception 'Product and size are required'; end if;
  if p_unit_price is null or p_unit_price::text in ('NaN', 'Infinity', '-Infinity') or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 99999999.99 then raise exception 'Price must be positive with at most two decimal places'; end if;
  update public.menu_catalog set unit_price = p_unit_price
   where shop_id = p_shop_id and product_id = trim(p_product_id) and size = trim(p_size)
  returning * into updated_row;
  if not found then raise exception 'Product or size not found'; end if;
  return updated_row;
end;
$function$;

-- triggers
CREATE TRIGGER menu_catalog_normalize_size BEFORE INSERT OR UPDATE OF size ON public.menu_catalog FOR EACH ROW EXECUTE FUNCTION normalize_menu_catalog_size();
CREATE TRIGGER orders_refuse_suspended_shop BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_refuse_suspended_shop();
CREATE TRIGGER orders_require_delivery_confirmation BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_require_delivery_confirmation();
CREATE TRIGGER trg_close_driver_links_on_final AFTER UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION close_driver_links_on_final();
CREATE TRIGGER trg_notify_new_order AFTER INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION notify_new_order();
CREATE TRIGGER trg_order_items_recalc_total AFTER INSERT OR DELETE OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION recalc_order_total();
CREATE TRIGGER trg_orders_status_event AFTER UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION log_order_status_change();
CREATE TRIGGER trg_orders_status_progression BEFORE UPDATE OF status ON public.orders FOR EACH ROW EXECUTE FUNCTION enforce_status_progression();
CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- row level security
alter table public."shop_members" enable row level security;
alter table public."platform_admins" enable row level security;
alter table public."menu_addons" enable row level security;
alter table public."menu_categories" enable row level security;
alter table public."menu_size_labels" enable row level security;
alter table public."orders" enable row level security;
alter table public."order_items" enable row level security;
alter table public."menu_catalog" enable row level security;
alter table public."order_driver_links" enable row level security;
alter table public."order_driver_events" enable row level security;
alter table public."order_driver_throttle" enable row level security;
alter table public."menu_product_addons" enable row level security;
alter table public."shop_tables" enable row level security;
alter table public."table_sessions" enable row level security;
alter table public."menu_product_addons_off" enable row level security;
alter table public."order_status_events" enable row level security;
alter table public."shops" enable row level security;
alter table public."menu_size_rename_log" enable row level security;
alter table public."push_config" enable row level security;
alter table public."push_subscriptions" enable row level security;
alter table public."push_deliveries" enable row level security;
alter table public."shop_subscription_events" enable row level security;
create policy "menu_size_labels_read" on public."menu_size_labels" for select to public using (true);
create policy "orders_platform_admin_read" on public."orders" for select to authenticated using (am_i_platform_admin());
create policy "push_subscriptions_delete_own" on public."push_subscriptions" for delete to authenticated using ((user_id = auth.uid()));
create policy "push_subscriptions_insert_own" on public."push_subscriptions" for insert to authenticated with check (((user_id = auth.uid()) AND is_shop_staff(shop_id)));
create policy "push_subscriptions_select_own" on public."push_subscriptions" for select to authenticated using ((user_id = auth.uid()));
create policy "push_subscriptions_update_own" on public."push_subscriptions" for update to authenticated using ((user_id = auth.uid())) with check (((user_id = auth.uid()) AND is_shop_staff(shop_id)));
create policy "shop_subscription_events_admin_read" on public."shop_subscription_events" for select to authenticated using (am_i_platform_admin());

-- table grants
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_addons" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_catalog" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_categories" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_product_addons" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_product_addons_off" to service_role;
grant SELECT on public."menu_size_labels" to anon;
grant SELECT on public."menu_size_labels" to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_size_labels" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."menu_size_rename_log" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."order_driver_events" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."order_driver_links" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."order_driver_throttle" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."order_items" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."order_status_events" to service_role;
grant SELECT on public."orders" to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."orders" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."platform_admins" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."push_config" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."push_deliveries" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."push_subscriptions" to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."push_subscriptions" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."shop_members" to service_role;
grant SELECT on public."shop_subscription_events" to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."shop_subscription_events" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."shop_tables" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."shops" to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public."table_sessions" to service_role;

-- function grants
grant EXECUTE on function public."admin_add_size"(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_add_size"(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_create_menu_addon"(p_shop_id text, p_name text, p_price numeric, p_sort_order integer, p_id text) to anon;
grant EXECUTE on function public."admin_create_menu_addon"(p_shop_id text, p_name text, p_price numeric, p_sort_order integer, p_id text) to authenticated;
grant EXECUTE on function public."admin_create_menu_addon"(p_shop_id text, p_name text, p_price numeric, p_sort_order integer, p_id text) to service_role;
grant EXECUTE on function public."admin_create_product"(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_create_product"(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_create_product_auto"(p_product_name text, p_category_id text, p_category_name text, p_sizes jsonb, p_ingredients text, p_subcategory_id text, p_subcategory_name text, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_delete_completed_orders"(p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_delete_completed_orders"(p_shop_id text) to service_role;
grant EXECUTE on function public."admin_delete_menu_addon"(p_id text, p_shop_id text) to anon;
grant EXECUTE on function public."admin_delete_menu_addon"(p_id text, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_delete_menu_addon"(p_id text, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_delete_menu_category"(p_id text, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_delete_menu_category"(p_id text, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_delete_order"(p_order_id uuid) to authenticated;
grant EXECUTE on function public."admin_delete_order"(p_order_id uuid) to service_role;
grant EXECUTE on function public."admin_delete_product"(p_product_id text, p_shop_id text) to anon;
grant EXECUTE on function public."admin_delete_product"(p_product_id text, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_delete_product"(p_product_id text, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_get_delivery_settings"(p_shop_id text) to anon;
grant EXECUTE on function public."admin_get_delivery_settings"(p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_get_delivery_settings"(p_shop_id text) to service_role;
grant EXECUTE on function public."admin_get_next_product_id"(p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_list_tables"(p_shop_id text) to anon;
grant EXECUTE on function public."admin_list_tables"(p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_list_tables"(p_shop_id text) to service_role;
grant EXECUTE on function public."admin_move_menu_category"(p_id text, p_direction integer, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_move_menu_category"(p_id text, p_direction integer, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_patch_delivery_settings"(p_shop_id text, p_patch jsonb) to authenticated;
grant EXECUTE on function public."admin_patch_delivery_settings"(p_shop_id text, p_patch jsonb) to service_role;
grant EXECUTE on function public."admin_save_delivery_settings"(p_shop_id text, p_settings jsonb) to anon;
grant EXECUTE on function public."admin_save_delivery_settings"(p_shop_id text, p_settings jsonb) to authenticated;
grant EXECUTE on function public."admin_save_delivery_settings"(p_shop_id text, p_settings jsonb) to service_role;
grant EXECUTE on function public."admin_set_addon_blocked_sizes"(p_sizes text[], p_shop_id text) to anon;
grant EXECUTE on function public."admin_set_addon_blocked_sizes"(p_sizes text[], p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_addon_blocked_sizes"(p_sizes text[], p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_addon_english"(p_id text, p_name_en text, p_en_reviewed boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_addon_english"(p_id text, p_name_en text, p_en_reviewed boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_category_english"(p_id text, p_name_en text, p_en_reviewed boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_category_english"(p_id text, p_name_en text, p_en_reviewed boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_product_active"(p_product_id text, p_is_active boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_product_active"(p_product_id text, p_is_active boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_product_addons"(p_product_id text, p_allowed jsonb, p_shop_id text) to anon;
grant EXECUTE on function public."admin_set_product_addons"(p_product_id text, p_allowed jsonb, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_product_addons"(p_product_id text, p_allowed jsonb, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_product_addons_off"(p_product_id text, p_off boolean, p_shop_id text) to anon;
grant EXECUTE on function public."admin_set_product_addons_off"(p_product_id text, p_off boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_product_addons_off"(p_product_id text, p_off boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_product_english"(p_product_id text, p_product_name_en text, p_ingredients_en text, p_en_reviewed boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_product_english"(p_product_id text, p_product_name_en text, p_ingredients_en text, p_en_reviewed boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_product_position"(p_product_id text, p_position integer, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_product_position"(p_product_id text, p_position integer, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_product_seasonal_price"(p_product_id text, p_seasonal_price boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_product_seasonal_price"(p_product_id text, p_seasonal_price boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_size_active"(p_product_id text, p_size text, p_is_active boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_set_size_active"(p_product_id text, p_size text, p_is_active boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_set_table_count"(p_shop_id text, p_count integer) to anon;
grant EXECUTE on function public."admin_set_table_count"(p_shop_id text, p_count integer) to authenticated;
grant EXECUTE on function public."admin_set_table_count"(p_shop_id text, p_count integer) to service_role;
grant EXECUTE on function public."admin_table_tokens"(p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_table_tokens"(p_shop_id text) to service_role;
grant EXECUTE on function public."admin_update_menu_addon"(p_id text, p_name text, p_price numeric, p_is_active boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_update_menu_addon"(p_id text, p_name text, p_price numeric, p_is_active boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_update_product"(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text, p_subcategory_id text, p_subcategory_name text, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_update_product"(p_product_id text, p_product_name text, p_category_id text, p_category_name text, p_ingredients text, p_subcategory_id text, p_subcategory_name text, p_shop_id text) to service_role;
grant EXECUTE on function public."admin_upsert_menu_category"(p_id text, p_name text, p_image_url text, p_sort_order integer, p_is_active boolean, p_shop_id text) to authenticated;
grant EXECUTE on function public."admin_upsert_menu_category"(p_id text, p_name text, p_image_url text, p_sort_order integer, p_is_active boolean, p_shop_id text) to service_role;
grant EXECUTE on function public."advance_order_status"(p_order_id uuid, p_new_status text) to authenticated;
grant EXECUTE on function public."advance_order_status"(p_order_id uuid, p_new_status text) to service_role;
grant EXECUTE on function public."am_i_platform_admin"() to authenticated;
grant EXECUTE on function public."am_i_platform_admin"() to service_role;
grant EXECUTE on function public."assert_admin"() to service_role;
grant EXECUTE on function public."assert_platform_admin"() to authenticated;
grant EXECUTE on function public."assert_platform_admin"() to service_role;
grant EXECUTE on function public."assert_shop_member"(p_shop_id text, p_roles text[]) to authenticated;
grant EXECUTE on function public."assert_shop_member"(p_shop_id text, p_roles text[]) to service_role;
grant EXECUTE on function public."cancel_order"(p_order_id uuid, p_reason text) to anon;
grant EXECUTE on function public."cancel_order"(p_order_id uuid, p_reason text) to authenticated;
grant EXECUTE on function public."cancel_order"(p_order_id uuid, p_reason text) to service_role;
grant EXECUTE on function public."canonical_size"(p_label text) to anon;
grant EXECUTE on function public."canonical_size"(p_label text) to authenticated;
grant EXECUTE on function public."canonical_size"(p_label text) to service_role;
grant EXECUTE on function public."close_driver_links_on_final"() to service_role;
grant EXECUTE on function public."close_table_session"(p_shop_id text, p_table_number integer) to anon;
grant EXECUTE on function public."close_table_session"(p_shop_id text, p_table_number integer) to authenticated;
grant EXECUTE on function public."close_table_session"(p_shop_id text, p_table_number integer) to service_role;
grant EXECUTE on function public."create_driver_link"(p_order_id uuid) to authenticated;
grant EXECUTE on function public."create_driver_link"(p_order_id uuid) to service_role;
grant EXECUTE, EXECUTE on function public."create_order"(p_items jsonb, p_shop_id text, p_table_session uuid) to anon;
grant EXECUTE, EXECUTE on function public."create_order"(p_items jsonb, p_shop_id text) to anon;
grant EXECUTE, EXECUTE on function public."create_order"(p_items jsonb, p_shop_id text, p_table_session uuid) to authenticated;
grant EXECUTE, EXECUTE on function public."create_order"(p_items jsonb, p_shop_id text) to authenticated;
grant EXECUTE, EXECUTE on function public."create_order"(p_items jsonb, p_shop_id text, p_table_session uuid) to service_role;
grant EXECUTE, EXECUTE on function public."create_order"(p_items jsonb, p_shop_id text) to service_role;
grant EXECUTE on function public."delete_completed_orders_by_id"(p_shop_id text, p_ids uuid[], p_months integer) to authenticated;
grant EXECUTE on function public."delete_completed_orders_by_id"(p_shop_id text, p_ids uuid[], p_months integer) to service_role;
grant EXECUTE on function public."delete_completed_orders_older_than"(p_shop_id text, p_months integer) to service_role;
grant EXECUTE on function public."driver_link_delivered"(p_token text) to anon;
grant EXECUTE on function public."driver_link_delivered"(p_token text) to authenticated;
grant EXECUTE on function public."driver_link_delivered"(p_token text) to service_role;
grant EXECUTE on function public."driver_link_start"(p_token text) to anon;
grant EXECUTE on function public."driver_link_start"(p_token text) to authenticated;
grant EXECUTE on function public."driver_link_start"(p_token text) to service_role;
grant EXECUTE on function public."driver_link_state"(p_order_id uuid) to authenticated;
grant EXECUTE on function public."driver_link_state"(p_order_id uuid) to service_role;
grant EXECUTE on function public."driver_link_view"(p_token text) to anon;
grant EXECUTE on function public."driver_link_view"(p_token text) to authenticated;
grant EXECUTE on function public."driver_link_view"(p_token text) to service_role;
grant EXECUTE on function public."driver_resolve"(p_token text) to service_role;
grant EXECUTE on function public."driver_throttle"(p_hash text) to service_role;
grant EXECUTE on function public."driver_token_hash"(p_token text) to service_role;
grant EXECUTE on function public."enforce_status_progression"() to anon;
grant EXECUTE on function public."enforce_status_progression"() to authenticated;
grant EXECUTE on function public."enforce_status_progression"() to service_role;
grant EXECUTE on function public."get_addon_settings_admin"(p_shop_id text) to anon;
grant EXECUTE on function public."get_addon_settings_admin"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_addon_settings_admin"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_addon_rules"(p_slug text) to anon;
grant EXECUTE on function public."get_menu_addon_rules"(p_slug text) to authenticated;
grant EXECUTE on function public."get_menu_addon_rules"(p_slug text) to service_role;
grant EXECUTE on function public."get_menu_addons"(p_shop_id text) to anon;
grant EXECUTE on function public."get_menu_addons"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_addons"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_addons_admin"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_addons_admin"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_bundle"(p_slug text) to anon;
grant EXECUTE on function public."get_menu_bundle"(p_slug text) to authenticated;
grant EXECUTE on function public."get_menu_bundle"(p_slug text) to service_role;
grant EXECUTE on function public."get_menu_catalog"(p_shop_id text) to anon;
grant EXECUTE on function public."get_menu_catalog"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_catalog"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_catalog_admin"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_catalog_admin"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_catalog_admin_v2"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_catalog_admin_v2"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_catalog_v2"(p_shop_id text) to anon;
grant EXECUTE on function public."get_menu_catalog_v2"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_catalog_v2"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_categories"(p_shop_id text) to anon;
grant EXECUTE on function public."get_menu_categories"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_categories"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_categories_admin"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_menu_categories_admin"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_menu_product_addons"(p_slug text) to anon;
grant EXECUTE on function public."get_menu_product_addons"(p_slug text) to authenticated;
grant EXECUTE on function public."get_menu_product_addons"(p_slug text) to service_role;
grant EXECUTE on function public."get_order_by_token"(p_token uuid) to anon;
grant EXECUTE on function public."get_order_by_token"(p_token uuid) to authenticated;
grant EXECUTE on function public."get_order_by_token"(p_token uuid) to service_role;
grant EXECUTE on function public."get_product_addons_admin"(p_shop_id text) to anon;
grant EXECUTE on function public."get_product_addons_admin"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_product_addons_admin"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_shop_billing"(p_shop_id text) to authenticated;
grant EXECUTE on function public."get_shop_billing"(p_shop_id text) to service_role;
grant EXECUTE on function public."get_shop_by_slug"(p_slug text) to anon;
grant EXECUTE on function public."get_shop_by_slug"(p_slug text) to authenticated;
grant EXECUTE on function public."get_shop_by_slug"(p_slug text) to service_role;
grant EXECUTE on function public."get_shop_state_by_slug"(p_slug text) to anon;
grant EXECUTE on function public."get_shop_state_by_slug"(p_slug text) to authenticated;
grant EXECUTE on function public."get_shop_state_by_slug"(p_slug text) to service_role;
grant EXECUTE on function public."is_shop_staff"(p_shop_id text) to authenticated;
grant EXECUTE on function public."is_shop_staff"(p_shop_id text) to service_role;
grant EXECUTE on function public."list_open_tables"(p_shop_id text) to anon;
grant EXECUTE on function public."list_open_tables"(p_shop_id text) to authenticated;
grant EXECUTE on function public."list_open_tables"(p_shop_id text) to service_role;
grant EXECUTE on function public."list_order_delivery_info"(p_order_ids uuid[]) to authenticated;
grant EXECUTE on function public."list_order_delivery_info"(p_order_ids uuid[]) to service_role;
grant EXECUTE on function public."list_orders_archive"(p_shop_id text, p_from timestamp with time zone, p_to timestamp with time zone, p_status text, p_channel text, p_search text, p_limit integer, p_offset integer) to authenticated;
grant EXECUTE on function public."list_orders_archive"(p_shop_id text, p_from timestamp with time zone, p_to timestamp with time zone, p_status text, p_channel text, p_search text, p_limit integer, p_offset integer) to service_role;
grant EXECUTE on function public."list_orders_for_day_shop"(p_shop_id text, p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;
grant EXECUTE on function public."list_orders_for_day_shop"(p_shop_id text, p_from timestamp with time zone, p_to timestamp with time zone) to service_role;
grant EXECUTE on function public."list_orders_shop"(p_shop_id text, p_limit integer, p_final_since timestamp with time zone) to authenticated;
grant EXECUTE on function public."list_orders_shop"(p_shop_id text, p_limit integer, p_final_since timestamp with time zone) to service_role;
grant EXECUTE on function public."log_order_status_change"() to service_role;
grant EXECUTE on function public."my_shops"() to authenticated;
grant EXECUTE on function public."my_shops"() to service_role;
grant EXECUTE on function public."normalize_egyptian_mobile"(p_raw text) to anon;
grant EXECUTE on function public."normalize_egyptian_mobile"(p_raw text) to authenticated;
grant EXECUTE on function public."normalize_egyptian_mobile"(p_raw text) to service_role;
grant EXECUTE on function public."normalize_menu_catalog_size"() to anon;
grant EXECUTE on function public."normalize_menu_catalog_size"() to authenticated;
grant EXECUTE on function public."normalize_menu_catalog_size"() to service_role;
grant EXECUTE on function public."notify_new_order"() to service_role;
grant EXECUTE on function public."open_table_session"(p_shop_id text, p_table_number integer) to service_role;
grant EXECUTE on function public."open_table_session_by_token"(p_token uuid) to anon;
grant EXECUTE on function public."open_table_session_by_token"(p_token uuid) to authenticated;
grant EXECUTE on function public."open_table_session_by_token"(p_token uuid) to service_role;
grant EXECUTE on function public."order_is_settled"(p_status text, p_channel text) to anon;
grant EXECUTE on function public."order_is_settled"(p_status text, p_channel text) to authenticated;
grant EXECUTE on function public."order_is_settled"(p_status text, p_channel text) to service_role;
grant EXECUTE on function public."orders_refuse_suspended_shop"() to anon;
grant EXECUTE on function public."orders_refuse_suspended_shop"() to authenticated;
grant EXECUTE on function public."orders_refuse_suspended_shop"() to service_role;
grant EXECUTE on function public."orders_require_delivery_confirmation"() to anon;
grant EXECUTE on function public."orders_require_delivery_confirmation"() to authenticated;
grant EXECUTE on function public."orders_require_delivery_confirmation"() to service_role;
grant EXECUTE, EXECUTE on function public."place_delivery_order"(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text, p_customer_location jsonb) to anon;
grant EXECUTE, EXECUTE on function public."place_delivery_order"(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text, p_customer_location jsonb, p_requested_for timestamp with time zone) to anon;
grant EXECUTE, EXECUTE on function public."place_delivery_order"(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text, p_customer_location jsonb, p_requested_for timestamp with time zone) to authenticated;
grant EXECUTE, EXECUTE on function public."place_delivery_order"(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text, p_customer_location jsonb) to authenticated;
grant EXECUTE, EXECUTE on function public."place_delivery_order"(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text, p_customer_location jsonb) to service_role;
grant EXECUTE, EXECUTE on function public."place_delivery_order"(p_shop_id text, p_items jsonb, p_customer_name text, p_customer_phone text, p_customer_address text, p_area_id text, p_payment_method text, p_customer_location jsonb, p_requested_for timestamp with time zone) to service_role;
grant EXECUTE on function public."platform_delete_shop"(p_shop_id text, p_confirm text) to authenticated;
grant EXECUTE on function public."platform_delete_shop"(p_shop_id text, p_confirm text) to service_role;
grant EXECUTE on function public."platform_keepalive"() to service_role;
grant EXECUTE on function public."platform_mark_shop_paid"(p_shop_id text, p_paid_on date) to authenticated;
grant EXECUTE on function public."platform_mark_shop_paid"(p_shop_id text, p_paid_on date) to service_role;
grant EXECUTE on function public."platform_overview"() to authenticated;
grant EXECUTE on function public."platform_overview"() to service_role;
grant EXECUTE on function public."platform_revoke_sessions"(p_user_id uuid) to authenticated;
grant EXECUTE on function public."platform_revoke_sessions"(p_user_id uuid) to service_role;
grant EXECUTE on function public."platform_save_shop_poster_layout"(p_shop_id text, p_layout jsonb) to anon;
grant EXECUTE on function public."platform_save_shop_poster_layout"(p_shop_id text, p_layout jsonb) to authenticated;
grant EXECUTE on function public."platform_save_shop_poster_layout"(p_shop_id text, p_layout jsonb) to service_role;
grant EXECUTE on function public."platform_set_shop_subscription"(p_shop_id text, p_status text, p_note text) to authenticated;
grant EXECUTE on function public."platform_set_shop_subscription"(p_shop_id text, p_status text, p_note text) to service_role;
grant EXECUTE on function public."platform_set_shop_theme"(p_shop_id text, p_brand_color text, p_logo_url text, p_cover_url text, p_theme_overrides jsonb) to authenticated;
grant EXECUTE on function public."platform_set_shop_theme"(p_shop_id text, p_brand_color text, p_logo_url text, p_cover_url text, p_theme_overrides jsonb) to service_role;
grant EXECUTE on function public."platform_shop_details"(p_shop_id text) to anon;
grant EXECUTE on function public."platform_shop_details"(p_shop_id text) to authenticated;
grant EXECUTE on function public."platform_shop_details"(p_shop_id text) to service_role;
grant EXECUTE on function public."platform_shop_impact"(p_shop_id text) to authenticated;
grant EXECUTE on function public."platform_shop_impact"(p_shop_id text) to service_role;
grant EXECUTE on function public."platform_shop_poster_layout"(p_shop_id text) to anon;
grant EXECUTE on function public."platform_shop_poster_layout"(p_shop_id text) to authenticated;
grant EXECUTE on function public."platform_shop_poster_layout"(p_shop_id text) to service_role;
grant EXECUTE on function public."platform_shop_stats"(p_shop_id text) to anon;
grant EXECUTE on function public."platform_shop_stats"(p_shop_id text) to authenticated;
grant EXECUTE on function public."platform_shop_stats"(p_shop_id text) to service_role;
grant EXECUTE on function public."platform_shop_subscription_history"(p_shop_id text) to authenticated;
grant EXECUTE on function public."platform_shop_subscription_history"(p_shop_id text) to service_role;
grant EXECUTE on function public."platform_shop_subscription_state"() to authenticated;
grant EXECUTE on function public."platform_shop_subscription_state"() to service_role;
grant EXECUTE on function public."platform_shop_theme_state"() to authenticated;
grant EXECUTE on function public."platform_shop_theme_state"() to service_role;
grant EXECUTE on function public."platform_stats"() to authenticated;
grant EXECUTE on function public."platform_stats"() to service_role;
grant EXECUTE on function public."platform_update_shop"(p_shop_id text, p_patch jsonb) to anon;
grant EXECUTE on function public."platform_update_shop"(p_shop_id text, p_patch jsonb) to authenticated;
grant EXECUTE on function public."platform_update_shop"(p_shop_id text, p_patch jsonb) to service_role;
grant EXECUTE on function public."public_delivery_settings"(p_shop_id text) to anon;
grant EXECUTE on function public."public_delivery_settings"(p_shop_id text) to authenticated;
grant EXECUTE on function public."public_delivery_settings"(p_shop_id text) to service_role;
grant EXECUTE on function public."public_delivery_tracking"(p_token uuid) to anon;
grant EXECUTE on function public."public_delivery_tracking"(p_token uuid) to authenticated;
grant EXECUTE on function public."public_delivery_tracking"(p_token uuid) to service_role;
grant EXECUTE on function public."push_claim_order"(p_secret text, p_order_id uuid) to anon;
grant EXECUTE on function public."push_claim_order"(p_secret text, p_order_id uuid) to authenticated;
grant EXECUTE on function public."push_claim_order"(p_secret text, p_order_id uuid) to service_role;
grant EXECUTE on function public."push_prune_endpoint"(p_secret text, p_endpoint text) to anon;
grant EXECUTE on function public."push_prune_endpoint"(p_secret text, p_endpoint text) to authenticated;
grant EXECUTE on function public."push_prune_endpoint"(p_secret text, p_endpoint text) to service_role;
grant EXECUTE on function public."push_secret_ok"(p_secret text) to service_role;
grant EXECUTE on function public."push_subscriptions_for_shop"(p_secret text, p_shop_id text) to anon;
grant EXECUTE on function public."push_subscriptions_for_shop"(p_secret text, p_shop_id text) to authenticated;
grant EXECUTE on function public."push_subscriptions_for_shop"(p_secret text, p_shop_id text) to service_role;
grant EXECUTE on function public."push_vapid"(p_secret text) to anon;
grant EXECUTE on function public."push_vapid"(p_secret text) to authenticated;
grant EXECUTE on function public."push_vapid"(p_secret text) to service_role;
grant EXECUTE on function public."recalc_order_total"() to anon;
grant EXECUTE on function public."recalc_order_total"() to authenticated;
grant EXECUTE on function public."recalc_order_total"() to service_role;
grant EXECUTE on function public."review_order"(p_order_id uuid, p_approve boolean, p_reason text) to anon;
grant EXECUTE on function public."review_order"(p_order_id uuid, p_approve boolean, p_reason text) to authenticated;
grant EXECUTE on function public."review_order"(p_order_id uuid, p_approve boolean, p_reason text) to service_role;
grant EXECUTE on function public."revoke_driver_link"(p_order_id uuid) to authenticated;
grant EXECUTE on function public."revoke_driver_link"(p_order_id uuid) to service_role;
grant EXECUTE on function public."set_updated_at"() to anon;
grant EXECUTE on function public."set_updated_at"() to authenticated;
grant EXECUTE on function public."set_updated_at"() to service_role;
grant EXECUTE on function public."shop_create"(p_shop_id text, p_name_ar text, p_name_en text, p_phone text, p_address text, p_copy_from text, p_owner_email text) to authenticated;
grant EXECUTE on function public."shop_create"(p_shop_id text, p_name_ar text, p_name_en text, p_phone text, p_address text, p_copy_from text, p_owner_email text) to service_role;
grant EXECUTE on function public."shop_next_due_date"(p_from date) to anon;
grant EXECUTE on function public."shop_next_due_date"(p_from date) to authenticated;
grant EXECUTE on function public."shop_next_due_date"(p_from date) to service_role;
grant EXECUTE on function public."shop_subscription_suspend_overdue"() to service_role;
grant EXECUTE on function public."staff_add"(p_shop_id text, p_email text, p_role text) to authenticated;
grant EXECUTE on function public."staff_add"(p_shop_id text, p_email text, p_role text) to service_role;
grant EXECUTE on function public."staff_confirm_delivery_order"(p_order_id uuid) to anon;
grant EXECUTE on function public."staff_confirm_delivery_order"(p_order_id uuid) to authenticated;
grant EXECUTE on function public."staff_confirm_delivery_order"(p_order_id uuid) to service_role;
grant EXECUTE on function public."staff_list"(p_shop_id text) to authenticated;
grant EXECUTE on function public."staff_list"(p_shop_id text) to service_role;
grant EXECUTE on function public."staff_open_table"(p_shop_id text, p_table_number integer) to anon;
grant EXECUTE on function public."staff_open_table"(p_shop_id text, p_table_number integer) to authenticated;
grant EXECUTE on function public."staff_open_table"(p_shop_id text, p_table_number integer) to service_role;
grant EXECUTE on function public."staff_remove"(p_shop_id text, p_user_id uuid) to authenticated;
grant EXECUTE on function public."staff_remove"(p_shop_id text, p_user_id uuid) to service_role;
grant EXECUTE on function public."staff_set_role"(p_shop_id text, p_user_id uuid, p_role text) to authenticated;
grant EXECUTE on function public."staff_set_role"(p_shop_id text, p_user_id uuid, p_role text) to service_role;
grant EXECUTE on function public."table_session_status"(p_session_id uuid) to anon;
grant EXECUTE on function public."table_session_status"(p_session_id uuid) to authenticated;
grant EXECUTE on function public."table_session_status"(p_session_id uuid) to service_role;
grant EXECUTE on function public."update_catalog_price"(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text) to authenticated;
grant EXECUTE on function public."update_catalog_price"(p_product_id text, p_size text, p_unit_price numeric, p_shop_id text) to service_role;

