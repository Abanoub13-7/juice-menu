-- 20261212233000_platform_admin_policies_require_aal2.sql
--
-- The other half of the two-step lock.
--
-- 20261212230000 put the requirement inside assert_platform_admin(), which every platform
-- RPC calls. But the platform admin also reaches data without that guard: assert_shop_member
-- and assert_shop_member_any_state let it past into every shop's RPCs, is_shop_admin and
-- is_shop_staff answer for it inside row and storage policies, two archive functions let it
-- delete orders, a trigger lets it write into a shop that is not serving, and a handful of
-- policies name it directly. All of those asked only "is this the platform admin", so a
-- password-only session could read every shop's orders, the customers' transfer pictures
-- and the subscription proofs, and delete orders, straight from the API.
--
-- This migration adds one question - "is this the platform admin, with the second step
-- done" - and puts it in place of the old one in every function and policy that grants
-- access. Each function below is the newest definition already in the tree with exactly one
-- line changed; nothing else in any of them is touched, so the shop branches behave as they
-- did at any assurance level and only the platform-admin branch now needs aal2.
--
-- The identity function am_i_platform_admin() is deliberately left alone: the console asks
-- it to know who is looking before it can tell them anything, and it grants nothing.

-- 1. the question ------------------------------------------------------------------
create or replace function public.platform_admin_verified()
returns boolean
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_aal text;
begin
  if auth.uid() is null then
    return false;
  end if;
  if not exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then
    return false;
  end if;
  -- a token that does not say it passed the second step has not passed it
  v_aal := nullif(auth.jwt() ->> 'aal', '');
  return v_aal = 'aal2';
end;
$function$;

revoke all on function public.platform_admin_verified() from public, anon;
grant execute on function public.platform_admin_verified() to authenticated, service_role;

-- 2. the functions that let the platform admin past a shop's guard -------------------
--    Each is the current definition from the tree, with public.am_i_platform_admin()
--    replaced by public.platform_admin_verified() and nothing else changed.

create or replace function public.assert_shop_member(
  p_shop_id text,
  p_roles text[] default array['owner', 'admin', 'barista']
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- The platform admin repairs billing, so it is never locked out of a shop.
  if public.platform_admin_verified() then
    return;
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    raise exception 'Not allowed for this shop';
  end if;

  -- A shop that is not serving has no console. Its people can still pay for it: the
  -- renewal functions call assert_shop_member_any_state instead of this one.
  if not public.shop_is_serving(p_shop_id) then
    raise exception 'shop_not_serving'
      using errcode = '23514',
            hint = 'الاشتراك مش مفعّل: جدّد الباقة الأول';
  end if;
end;
$function$;

create or replace function public.assert_shop_member_any_state(
  p_shop_id text,
  p_roles text[] default array['owner', 'admin', 'barista']
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if public.platform_admin_verified() then
    return;
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    raise exception 'Not allowed for this shop';
  end if;
end;
$function$;

create or replace function public.delete_completed_orders_by_id(
  p_shop_id text,
  p_ids uuid[],
  p_months integer default 3
)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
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
  if not public.platform_admin_verified() then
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

create or replace function public.delete_completed_orders_older_than(
  p_shop_id text,
  p_months integer default 3
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_months integer := greatest(1, least(coalesce(p_months, 3), 60));
  v_removed integer;
begin
  if nullif(btrim(coalesce(p_shop_id, '')), '') is null then
    raise exception 'Shop is required';
  end if;

  -- The shop's owner, or the platform admin. Not a barista, not a manager.
  if not public.platform_admin_verified() then
    perform public.assert_shop_member(p_shop_id, array['owner']);
  end if;

  delete from public.orders
   where shop_id = p_shop_id
     and status = 'completed'
     and created_at < now() - make_interval(months => v_months);

  get diagnostics v_removed = row_count;
  return coalesce(v_removed, 0);
end;
$$;

create or replace function public.is_shop_admin(p_shop_id text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
  select public.platform_admin_verified() or exists (
    select 1
      from public.shop_members m
     where m.shop_id = p_shop_id
       and m.user_id = auth.uid()
       and m.role in ('owner', 'admin')
  );
$function$;

create or replace function public.is_shop_staff(p_shop_id text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null
     and (
       public.platform_admin_verified()
       or exists (
         select 1 from public.shop_members m
          where m.shop_id = p_shop_id and m.user_id = auth.uid()
       )
     );
$$;

create or replace function public.refuse_writes_when_not_serving()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_shop text;
  v_row jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
  -- The nightly job and anything running as the service role have no auth.uid(),
  -- and the platform admin is the login that repairs billing: neither is locked.
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if public.platform_admin_verified() then
    return coalesce(new, old);
  end if;

  v_shop := coalesce(v_row->>'shop_id', v_row->>'id');
  if v_shop is null then
    return coalesce(new, old);
  end if;

  if not public.shop_is_serving(v_shop) then
    raise exception 'shop_not_serving'
      using errcode = '23514',
            hint = 'الاشتراك مش مفعّل: جدّد الباقة الأول';
  end if;

  return coalesce(new, old);
end;
$function$;

-- 4. the policies that named the plain admin check ------------------------------------
drop policy if exists orders_platform_admin_read on public.orders;
create policy orders_platform_admin_read on public.orders
  for select to authenticated
  using (public.platform_admin_verified());

drop policy if exists shop_subscription_events_admin_read on public.shop_subscription_events;
create policy shop_subscription_events_admin_read on public.shop_subscription_events
  for select to authenticated using (public.platform_admin_verified());

-- the shop's own pictures: the platform admin uploads and replaces them for a shop
drop policy if exists shop_assets_admin_insert on storage.objects;
create policy shop_assets_admin_insert on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'shop-assets' and public.platform_admin_verified());

drop policy if exists shop_assets_admin_update on storage.objects;
create policy shop_assets_admin_update on storage.objects
  for update
  to authenticated
  using (bucket_id = 'shop-assets' and public.platform_admin_verified())
  with check (bucket_id = 'shop-assets' and public.platform_admin_verified());

drop policy if exists shop_assets_admin_delete on storage.objects;
create policy shop_assets_admin_delete on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'shop-assets' and public.platform_admin_verified());

-- the customer's transfer picture on an order
drop policy if exists order_proofs_admin_delete on storage.objects;
create policy order_proofs_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'order-proofs' and public.platform_admin_verified());

-- the shop's transfer picture for its subscription, read by the shop or the platform
drop policy if exists subscription_proofs_read on storage.objects;
create policy subscription_proofs_read on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'subscription-proofs'
    and (
      public.is_shop_member(split_part(name, '/', 1))
      or public.platform_admin_verified()
    )
  );
