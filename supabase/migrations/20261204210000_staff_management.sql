-- =============================================================================
-- 20261204210000_staff_management.sql
-- Batch 5. Shops, the people who work in them, and creating a new shop.
--
-- Adds, and changes nothing else (no table is altered, no row of existing data
-- is touched except the one seed row in platform_admins):
--   platform_admins                - the accounts allowed to create shops
--   assert_platform_admin()        - raises unless the caller is one of them
--   am_i_platform_admin()          - true/false, so the app can hide the button
--   my_shops()                     - the shops the signed-in account belongs to
--   staff_list(p_shop_id)          - the people of one shop (owner and admin)
--   staff_add(p_shop_id, ...)      - add a person by email (owner only)
--   staff_set_role(p_shop_id, ...) - change a role (owner only)
--   staff_remove(p_shop_id, ...)   - remove a person (owner only)
--   shop_create(...)               - a whole new shop in one transaction
--
-- Rules kept from batch 6: the shop id always comes from the caller and every
-- function checks membership of THAT shop first. A shop must always keep at
-- least one owner. A login is created by the create-shop Edge Function (or by
-- hand), never here: these functions only ever attach an account that exists.
--
-- Safe to run twice (create or replace + on conflict). Rollback:
-- supabase/rollback/20261204210000_staff_management_rollback.sql
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Who may create a shop. One row today: the platform owner's account.
-- Not readable from the browser (RLS on, no policy, no grants).
-- ---------------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id   uuid primary key,
  note      text,
  added_at  timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

insert into public.platform_admins (user_id, note)
values ('860f42cf-6edc-47f1-81cc-d05dbe89ba5d', 'platform owner')
on conflict (user_id) do nothing;

create or replace function public.assert_platform_admin()
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then
    raise exception 'Not allowed';
  end if;
end;
$function$;

revoke all on function public.assert_platform_admin() from public, anon;
grant execute on function public.assert_platform_admin() to authenticated, service_role;

create or replace function public.am_i_platform_admin()
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if auth.uid() is null then
    return false;
  end if;
  return exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
end;
$function$;

revoke all on function public.am_i_platform_admin() from public, anon;
grant execute on function public.am_i_platform_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- my_shops: which shops am I in, and with what role. No shop parameter.
-- ---------------------------------------------------------------------------
create or replace function public.my_shops()
returns table (shop_id text, name_ar text, name_en text, role text, is_active boolean)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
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

revoke all on function public.my_shops() from public, anon;
grant execute on function public.my_shops() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- staff_list: the people of one shop, with their email.
-- Owner and admin of that shop may look. (If that ever becomes owner-only,
-- change the array below to array['owner'] and nothing else.)
-- ---------------------------------------------------------------------------
create or replace function public.staff_list(p_shop_id text)
returns table (user_id uuid, email text, role text, member_since timestamptz)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  return query
    select m.user_id, u.email, m.role, m.created_at
    from public.shop_members m
    left join auth.users u on u.id = m.user_id
    where m.shop_id = p_shop_id
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.email;
end;
$function$;

revoke all on function public.staff_list(text) from public, anon;
grant execute on function public.staff_list(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- staff_add: attach an existing login to a shop. Owner of that shop only,
-- plus the platform admin so a shop with no members yet can be started.
-- The login itself is created elsewhere (Edge Function / admin API).
-- ---------------------------------------------------------------------------
create or replace function public.staff_add(p_shop_id text, p_email text, p_role text)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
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

revoke all on function public.staff_add(text, text, text) from public, anon;
grant execute on function public.staff_add(text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- staff_set_role: change one person's role in one shop. Owner only.
-- ---------------------------------------------------------------------------
create or replace function public.staff_set_role(p_shop_id text, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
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

revoke all on function public.staff_set_role(text, uuid, text) from public, anon;
grant execute on function public.staff_set_role(text, uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- staff_remove: remove one person from one shop. Owner only.
-- ---------------------------------------------------------------------------
create or replace function public.staff_remove(p_shop_id text, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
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

revoke all on function public.staff_remove(text, uuid) from public, anon;
grant execute on function public.staff_remove(text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- shop_create: a whole new shop in one transaction. Platform admin only.
-- Creates the shop row, the first owner (an account that already exists) and
-- a copy of another shop's menu. Everything or nothing.
-- ---------------------------------------------------------------------------
create or replace function public.shop_create(
  p_shop_id     text,
  p_name_ar     text,
  p_name_en     text,
  p_phone       text,
  p_address     text,
  p_copy_from   text,
  p_owner_email text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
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

revoke all on function public.shop_create(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.shop_create(text, text, text, text, text, text, text) to authenticated, service_role;

commit;
