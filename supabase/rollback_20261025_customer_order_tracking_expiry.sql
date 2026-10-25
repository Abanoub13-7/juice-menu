-- Rollback for 20261025_customer_order_tracking_expiry.sql
-- Restores the get_order_by_token(uuid) definition observed on production
-- (project juice-menu) on 2026-10-25 immediately before the expiry migration.
create or replace function public.get_order_by_token(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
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
        'notes', i.notes
      ) order by i.id) from public.order_items i where i.order_id = o.id),
      '[]'::jsonb
    )
  )
  into result
  from public.orders o
  where o.public_token = p_token;
  return result;
end;
$$;
revoke all on function public.get_order_by_token(uuid) from public;
grant execute on function public.get_order_by_token(uuid) to anon, authenticated;
