-- The one call behind the platform's shop page: what the shop is doing right now, who is
-- working, and the handful of facts a fault check needs. Everything the page shows about
-- the shop's own activity comes from here, so the page never has to reach a table itself.
create or replace function public.platform_shop_live(p_shop_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  result jsonb;
  day_start timestamptz;
begin
  perform public.assert_platform_admin();

  -- The shop's day starts at 6 in the morning, Cairo time: the same boundary the board and
  -- the stats function use, so "today" means the same thing on every screen.
  day_start := (date_trunc('day', (now() - interval '6 hours') at time zone 'Africa/Cairo') at time zone 'Africa/Cairo') + interval '6 hours';

  select jsonb_build_object(
    'shop_id', p_shop_id,
    'generated_at', now(),
    'shop', jsonb_build_object(
      'is_active', coalesce((select s.is_active from public.shops s where s.id = p_shop_id), false),
      'delivery_enabled', coalesce((select s.delivery_enabled from public.shops s where s.id = p_shop_id), false),
      'delivery_areas', coalesce((select jsonb_array_length(coalesce(s.delivery_areas, '[]'::jsonb)) from public.shops s where s.id = p_shop_id), 0),
      'delivery_minimum', (select s.delivery_minimum from public.shops s where s.id = p_shop_id)
    ),
    'orders', jsonb_build_object(
      'in_flight', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.status in ('new', 'preparing', 'ready')),
      'new', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.status = 'new'),
      'preparing', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.status = 'preparing'),
      'ready', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.status = 'ready'),
      'oldest_new_minutes', (select floor(extract(epoch from now() - min(o.created_at)) / 60)::int from public.orders o where o.shop_id = p_shop_id and o.status = 'new'),
      'oldest_in_flight_minutes', (select floor(extract(epoch from now() - min(o.created_at)) / 60)::int from public.orders o where o.shop_id = p_shop_id and o.status in ('new', 'preparing', 'ready')),
      'last_order_at', (select max(o.created_at) from public.orders o where o.shop_id = p_shop_id),
      'today', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.created_at >= day_start),
      'last_24h', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.created_at >= now() - interval '24 hours'),
      'settled_7d', (select count(*) from public.orders o where o.shop_id = p_shop_id and o.created_at >= now() - interval '7 days' and public.order_is_settled(o.status, o.channel))
    ),
    'tables', jsonb_build_object(
      'total', (select count(*) from public.shop_tables t where t.shop_id = p_shop_id),
      'open', (select count(*) from public.table_sessions ts where ts.shop_id = p_shop_id and ts.status = 'open'),
      'oldest_open_hours', (select floor(extract(epoch from now() - min(ts.opened_at)) / 3600)::int from public.table_sessions ts where ts.shop_id = p_shop_id and ts.status = 'open'),
      'open_numbers', coalesce((select jsonb_agg(ts.table_number order by ts.table_number) from public.table_sessions ts where ts.shop_id = p_shop_id and ts.status = 'open'), '[]'::jsonb)
    ),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
               'email', coalesce(u.email, m.user_id::text),
               'role', m.role,
               'last_seen', seen.last_seen,
               'last_action_at', acted.last_action_at,
               'actions_7d', coalesce(acted.actions_7d, 0)
             ) order by seen.last_seen desc nulls last, coalesce(u.email, ''))
        from public.shop_members m
        left join auth.users u on u.id = m.user_id
        left join lateral (
          select max(p.last_seen) as last_seen
            from public.push_subscriptions p
           where p.user_id = m.user_id and p.dead_at is null
        ) seen on true
        left join lateral (
          select max(e.at) as last_action_at, count(*) as actions_7d
            from public.order_status_events e
           where e.actor_user_id = m.user_id
             and e.shop_id = p_shop_id
             and e.at >= now() - interval '7 days'
        ) acted on true
       where m.shop_id = p_shop_id
    ), '[]'::jsonb),
    'push', jsonb_build_object(
      'active', (select count(*) from public.push_subscriptions p where p.shop_id = p_shop_id and p.dead_at is null),
      'dead', (select count(*) from public.push_subscriptions p where p.shop_id = p_shop_id and p.dead_at is not null),
      'last_seen', (select max(p.last_seen) from public.push_subscriptions p where p.shop_id = p_shop_id and p.dead_at is null)
    ),
    'menu', jsonb_build_object(
      'products', (select count(*) from public.menu_catalog c where c.shop_id = p_shop_id and coalesce(c.is_active, true)),
      'categories', (select count(*) from public.menu_categories c where c.shop_id = p_shop_id and coalesce(c.is_active, true))
    ),
    'captcha_configured', coalesce((
      select nullif(cc.turnstile_site_key, '') is not null and nullif(cc.turnstile_secret, '') is not null
        from public.captcha_config cc
       limit 1
    ), false),
    'payment_channels', (select count(*) from public.platform_payment_channels ch where ch.is_active),
    'alerts_open', (select count(*) from public.security_alerts a where a.seen_at is null and a.shop_id = p_shop_id)
  ) into result;

  return result;
end;
$function$;

revoke all on function public.platform_shop_live(text) from public, anon;
grant execute on function public.platform_shop_live(text) to authenticated;
