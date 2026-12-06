-- Undo 20261206230000_order_archive.sql. The audit rows go with the table, and the
-- board's feed returns to its two-argument form (every order, no cutoff).

drop function if exists public.delete_completed_orders_older_than(text, integer);
drop function if exists public.list_orders_archive(text, timestamptz, timestamptz, text, text, text, integer, integer);

drop trigger if exists trg_orders_status_event on public.orders;
drop function if exists public.log_order_status_change();
drop table if exists public.order_status_events;

drop function if exists public.list_orders_shop(text, integer, timestamptz);

create or replace function public.list_orders_shop(p_shop_id text, p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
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
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) t;

  return result;
end;
$$;

revoke all on function public.list_orders_shop(text, integer) from public, anon;
grant execute on function public.list_orders_shop(text, integer) to authenticated;
