-- PROPOSED — NOT APPLIED — kept outside supabase/migrations/ on purpose.
-- Apply only after explicit approval, as a NEW migration (new 14-digit version),
-- never on the production project before a staff-account check (see impact).
--
-- Impact on current users (production has 1 auth user, role = admin):
--   * The admin account keeps full barista + admin access.
--   * Any signed-in account WITHOUT app_metadata.role in ('admin','barista')
--     can no longer read orders or advance their status (dashboard shows empty /
--     "تعذر تحديث حالة الطلب"). New barista accounts must be given
--     app_metadata.role = 'barista' (same way admin is set, see
--     ADMIN_PRICE_MANAGEMENT.md) and sign in again to refresh the JWT.
--   * Customers (anon) are not affected: they use create_order / get_order_by_token.
--
-- Rollback (inverse): recreate policies "authenticated can read orders" /
-- "authenticated can read order items" with USING (true), restore
-- advance_order_status without the role check (supabase/migrations/
-- 20260912203741_… has the original body), and reset search_path with
-- `alter function ... reset search_path`.

begin;

-- 1. advance_order_status: require a staff role, not just a login.
create or replace function public.advance_order_status(p_order_id uuid, p_new_status text)
returns public.orders
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  changed public.orders;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') not in ('admin', 'barista') then
    raise exception 'Barista or admin role required';
  end if;
  update public.orders
  set status = p_new_status, updated_at = now()
  where id = p_order_id;
  if not found then raise exception 'Order not found'; end if;
  select * into changed from public.orders where id = p_order_id;
  return changed;
end;
$$;
revoke all on function public.advance_order_status(uuid, text) from public, anon;
grant execute on function public.advance_order_status(uuid, text) to authenticated;

-- 2. Staff-only reads (also applies to Realtime postgres_changes on orders).
drop policy if exists "authenticated can read orders" on public.orders;
create policy "staff can read orders" on public.orders
  for select to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'barista'));

drop policy if exists "authenticated can read order items" on public.order_items;
create policy "staff can read order items" on public.order_items
  for select to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'barista'));

-- 3. Fixed search_path on the two trigger functions flagged by the advisor.
alter function public.set_updated_at() set search_path = pg_catalog, public;
alter function public.enforce_status_progression() set search_path = pg_catalog, public;

-- 4. Trigger-only function should not be callable through the API.
revoke execute on function public.recalc_order_total() from anon, authenticated;

commit;
