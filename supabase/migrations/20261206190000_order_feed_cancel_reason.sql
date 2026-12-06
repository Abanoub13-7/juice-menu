-- The order feed is what the online-orders page reads, and the folded «ملغي»
-- section takes the cancellation reason from it. The feed never carried the
-- reason, so every cancelled order read «من غير سبب مسجل» even when a reason was
-- recorded. Two keys added, nothing else changes.
CREATE OR REPLACE FUNCTION public.list_orders_shop(p_shop_id text, p_limit integer DEFAULT 100)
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
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) t;

  return result;
end;
$function$
;
