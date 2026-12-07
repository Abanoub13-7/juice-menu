-- Archive delete gate.
--
-- The console deletes completed orders by an explicit id list
-- (src/lib/orders.ts -> delete_completed_orders_by_id). That function and the
-- settlement rule it depends on were hand-applied in production before this file
-- existed, so a fresh database never had them, and a replay re-granted the old
-- window-based delete to the app roles.
--
-- Everything here is idempotent: create or replace, then revoke/grant. Order
-- matters only inside the file (settlement rule first, then the gate that uses it).

-- 1) Settlement rule, used by the gate below.
create or replace function public.order_is_settled(p_status text, p_channel text)
returns boolean
language sql
immutable
as $function$
  -- An order counts as money only when it is really finished. A delivery order ends at
  -- «تم التسليم» (the driver confirms it), a dine-in order at «مكتمل». Cancelled never
  -- counts. The console uses the same rule in src/lib/settlement.ts.
  select case
    when p_status = 'cancelled' then false
    when p_channel = 'delivery' then p_status in ('delivered', 'completed')
    else p_status = 'completed'
  end
$function$;

revoke all on function public.order_is_settled(text, text) from public;
grant execute on function public.order_is_settled(text, text) to anon, authenticated, service_role;

-- 2) The gate the console calls: the id list is the whole selection, and every row
-- is still checked against this shop, a settled status and the window, so a forged
-- id for a live order removes nothing.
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

revoke all on function public.delete_completed_orders_by_id(text, uuid[], integer) from public, anon;
grant execute on function public.delete_completed_orders_by_id(text, uuid[], integer) to authenticated, service_role;

-- 3) The old window-based delete stays in the schema for the service role only.
-- App roles may not call it: it removes a whole cutoff window with no id list.
revoke all on function public.delete_completed_orders_older_than(text, integer) from public, anon, authenticated;
grant execute on function public.delete_completed_orders_older_than(text, integer) to service_role;
