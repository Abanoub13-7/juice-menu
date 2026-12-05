-- A per-shop statistics read for the platform dashboard, so the shop page can show the
-- shop's own numbers instead of only today's two tiles.
--
-- What it adds: one function, platform_shop_stats(p_shop_id). It returns lifetime totals,
-- the last 30 days, a day series, the status breakdown, the busiest hours and the top
-- products for that shop. Platform admin only (assert_platform_admin), read-only.
-- Nothing else changes: no table, no column, no existing function is touched.
-- Rollback: supabase/rollback/20261205130000_platform_shop_stats_rollback.sql

begin;

create or replace function public.platform_shop_stats(p_shop_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  result jsonb;
begin
  perform public.assert_platform_admin();

  select jsonb_build_object(
    'shop_id', p_shop_id,
    'orders_total', count(*),
    'revenue_total', coalesce(sum(o.total_amount), 0),
    'orders_30d', count(*) filter (where o.created_at >= now() - interval '30 days'),
    'revenue_30d', coalesce(sum(o.total_amount) filter (where o.created_at >= now() - interval '30 days'), 0),
    'avg_order_30d', coalesce(round(avg(o.total_amount) filter (where o.created_at >= now() - interval '30 days'), 2), 0),
    'first_order_at', min(o.created_at),
    'last_order_at', max(o.created_at),
    'by_status', coalesce((
      select jsonb_object_agg(s.status, s.n)
      from (select o2.status, count(*) n from public.orders o2 where o2.shop_id = p_shop_id group by o2.status) s
    ), '{}'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'orders', coalesce(t.n, 0), 'revenue', coalesce(t.revenue, 0)) order by d.day)
      from (
        select to_char((date_trunc('day', now() at time zone 'Africa/Cairo') - (g || ' days')::interval), 'YYYY-MM-DD') as day
        from generate_series(0, 29) as g
      ) d
      left join (
        select to_char(o3.created_at at time zone 'Africa/Cairo', 'YYYY-MM-DD') as day, count(*) n, sum(o3.total_amount) revenue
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

revoke execute on function public.platform_shop_stats(text) from public;
grant execute on function public.platform_shop_stats(text) to authenticated, service_role;

commit;
