-- The archive, the board's finished columns, and who handled an order.
--
-- 1) The board stops carrying finished work from yesterday. `list_orders_shop` gains
--    an optional cutoff: when it is given, an order that is already finished
--    (completed or delivered) is returned only if it was created at or after it.
--    A request that omits it behaves exactly as before.
-- 2) `list_orders_archive` is the read-only feed behind «كل الطلبات»: one page of
--    orders, newest first, filtered by date range, status, channel and a code or
--    phone search, plus the total so the page can count pages.
-- 3) `order_status_events` records every status change with who made it. It is
--    written by a trigger on `orders`, so no function can move an order without
--    leaving a row, and the archive can say «مين تعامل» instead of guessing.
-- 4) `delete_completed_orders_older_than` is the guarded cleanup: completed orders
--    only, older than the given number of months, for the shop's owner or the
--    platform admin. The CSV the page exports first is the surviving record.

-- 1) The board's feed, now able to leave yesterday's finished work behind.
create or replace function public.list_orders_shop(
  p_shop_id text,
  p_limit integer default 100,
  p_final_since timestamptz default null
)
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
      and (
        p_final_since is null
        or o.status not in ('completed', 'delivered')
        or o.created_at >= p_final_since
      )
    order by o.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) t;

  return result;
end;
$$;

-- The two-argument form would now be ambiguous with the new default, so it goes.
drop function if exists public.list_orders_shop(text, integer);

revoke all on function public.list_orders_shop(text, integer, timestamptz) from public, anon;
grant execute on function public.list_orders_shop(text, integer, timestamptz) to authenticated;

-- 3) Who moved the order. The trigger is the guard: any path that changes a status
--    leaves a row, including the driver link's own functions.
create table if not exists public.order_status_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  shop_id text not null,
  from_status text,
  to_status text not null,
  actor_user_id uuid,
  at timestamptz not null default now()
);

create index if not exists idx_order_status_events_order on public.order_status_events (order_id, at desc);
create index if not exists idx_order_status_events_shop on public.order_status_events (shop_id, at desc);

alter table public.order_status_events enable row level security;
revoke all on public.order_status_events from anon, authenticated;

create or replace function public.log_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if new.status is distinct from old.status then
    insert into public.order_status_events (order_id, shop_id, from_status, to_status, actor_user_id)
    values (new.id, new.shop_id, old.status, new.status, auth.uid());
  end if;
  return null;
end;
$$;

drop trigger if exists trg_orders_status_event on public.orders;
create trigger trg_orders_status_event
  after update of status on public.orders
  for each row execute function public.log_order_status_change();

revoke all on function public.log_order_status_change() from public, anon, authenticated;

-- 2) One page of the archive, newest first, with the total behind the filter.
create or replace function public.list_orders_archive(
  p_shop_id text,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_status text default null,
  p_channel text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total integer;
  v_rows jsonb;
begin
  -- History is the shop's own record: its owner or a manager reads it.
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  with filtered as (
    select o.id, o.display_code, o.created_at, o.channel, o.table_number,
           o.customer_name, o.customer_phone, o.total_amount, o.status
      from public.orders o
     where o.shop_id = p_shop_id
       and (p_from is null or o.created_at >= p_from)
       and (p_to is null or o.created_at < p_to)
       and (p_status is null or o.status = p_status)
       and (p_channel is null or o.channel = p_channel)
       and (
         v_search is null
         or o.display_code ilike '%' || v_search || '%'
         or o.customer_phone ilike '%' || v_search || '%'
       )
  ), counted as (
    select count(*)::int as total from filtered
  ), page as (
    select f.* from filtered f order by f.created_at desc limit v_limit offset v_offset
  )
  select
    (select total from counted),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'display_code', p.display_code,
        'created_at', p.created_at,
        'channel', p.channel,
        'table_number', p.table_number,
        'customer_name', p.customer_name,
        'customer_phone', p.customer_phone,
        'total_amount', p.total_amount,
        'status', p.status,
        -- Who handled it: the recorded status change first, then the driver link's
        -- own event. Orders from before the audit table existed have neither, and
        -- the page leaves that cell empty rather than inventing a name.
        'handled_by', coalesce(
          (
            select au.email
              from public.order_status_events e
              join auth.users au on au.id = e.actor_user_id
             where e.order_id = p.id
             order by e.at desc
             limit 1
          ),
          (
            select 'السواق'::text
              from public.order_driver_events de
             where de.order_id = p.id
             order by de.at desc
             limit 1
          )
        )
      ) order by p.created_at desc)
      from page p
    ), '[]'::jsonb)
    into v_total, v_rows;

  return jsonb_build_object('total', coalesce(v_total, 0), 'rows', v_rows);
end;
$$;

revoke all on function public.list_orders_archive(text, timestamptz, timestamptz, text, text, text, integer, integer) from public, anon;
grant execute on function public.list_orders_archive(text, timestamptz, timestamptz, text, text, text, integer, integer) to authenticated;

-- 4) The guarded cleanup. Completed only, older than the window, owner or platform
--    admin. Everything else is refused.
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
  if not public.am_i_platform_admin() then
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

revoke all on function public.delete_completed_orders_older_than(text, integer) from public, anon;
grant execute on function public.delete_completed_orders_older_than(text, integer) to authenticated;
