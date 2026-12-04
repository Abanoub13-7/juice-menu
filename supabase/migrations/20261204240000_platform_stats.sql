-- The platform's own numbers, for the dashboard header.
--
-- One call returns every figure the dashboard shows, all of them counted from the
-- tables themselves. Nothing here is estimated or kept in a counter column, so the
-- numbers cannot drift from the data.
--
-- Windows: "today" starts at midnight Africa/Cairo (the shops' timezone, the same
-- one platform_overview uses), "7 days" is today plus the six before it, "30 days"
-- is today plus the twenty-nine before it, and "all time" is every row.

create or replace function public.platform_stats()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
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
    'orders_today', (select count(*)::int from public.orders o where o.created_at >= v_today),
    'revenue_today', (select coalesce(sum(o.total_amount), 0) from public.orders o where o.created_at >= v_today),
    'orders_7d', (select count(*)::int from public.orders o where o.created_at >= v_7d),
    'revenue_7d', (select coalesce(sum(o.total_amount), 0) from public.orders o where o.created_at >= v_7d),
    'orders_30d', (select count(*)::int from public.orders o where o.created_at >= v_30d),
    'revenue_30d', (select coalesce(sum(o.total_amount), 0) from public.orders o where o.created_at >= v_30d),
    'orders_all', (select count(*)::int from public.orders),
    'revenue_all', (select coalesce(sum(o.total_amount), 0) from public.orders o),
    'avg_order_30d', (
      select case when count(*) = 0 then 0 else round(avg(o.total_amount), 2) end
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
        select (o.created_at at time zone 'Africa/Cairo')::date as day,
               count(*)::int as n,
               sum(o.total_amount) as r
        from public.orders o
        where o.created_at >= v_7d
        group by 1
      ) t on t.day = (d.day at time zone 'Africa/Cairo')::date
    ),

    -- the busiest shop in the last 30 days, by order count
    'top_shop_30d', (
      select jsonb_build_object('shop_id', o.shop_id, 'name_ar', s.name_ar, 'orders', count(*)::int)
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

revoke all on function public.platform_stats() from public, anon;
grant execute on function public.platform_stats() to authenticated, service_role;
