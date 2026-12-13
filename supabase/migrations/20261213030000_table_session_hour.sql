-- A table session lasts one hour from the scan, and the server decides when it ends.
--
-- A guest scans the card on the table, leaves, and later opens the same browser at home
-- and orders "from table 1": the shop then has an order on a table nobody is sitting at.
-- The session now carries the moment it was first scanned and the moment it runs out, and
-- an order for a table is refused once that hour has passed - in the database, so clearing
-- the browser or editing anything on the phone changes nothing.

alter table public.table_sessions
  add column if not exists scanned_at timestamp with time zone,
  add column if not exists expires_at timestamp with time zone;

-- The scans already running: their hour starts from the visit they belong to.
update public.table_sessions
   set scanned_at = coalesce(scanned_at, opened_at),
       expires_at = coalesce(expires_at, coalesce(scanned_at, opened_at) + interval '1 hour')
 where status = 'open';

-- The scan itself: joining a visit stamps the hour once, and the first scan is what the
-- hour counts from. A second scan inside the hour joins the same session and does not
-- extend it.
create or replace function public.open_table_session_by_token(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  table_row public.shop_tables;
  existing public.table_sessions;
  stamped public.table_sessions;
begin
  if p_token is null then raise exception 'Unknown table'; end if;
  select * into table_row from public.shop_tables t where t.access_token = p_token limit 1;
  if table_row.table_number is null then raise exception 'Unknown table'; end if;
  if not exists (select 1 from public.shops s where s.id = table_row.shop_id and s.is_active) then
    raise exception 'Unknown or inactive shop';
  end if;
  -- A scan may only join a visit staff already opened.
  select * into existing
    from public.table_sessions s
   where s.shop_id = table_row.shop_id and s.table_number = table_row.table_number and s.status = 'open'
   limit 1;
  if not found then raise exception 'Table is closed:%', table_row.table_number; end if;

  -- Past its hour the visit is over: it is closed here, so the next scan starts a new one
  -- only after staff open the table again.
  if existing.expires_at is not null and existing.expires_at <= now() then
    update public.table_sessions
       set status = 'closed', closed_at = now()
     where id = existing.id;
    raise exception 'Table session expired:%', table_row.table_number;
  end if;

  update public.table_sessions
     set scanned_at = coalesce(scanned_at, now()),
         expires_at = coalesce(expires_at, coalesce(scanned_at, now()) + interval '1 hour')
   where id = existing.id
  returning * into stamped;

  return jsonb_build_object(
    'session_id', stamped.id,
    'shop_id', table_row.shop_id,
    'table_number', table_row.table_number,
    'opened_at', stamped.opened_at,
    'scanned_at', stamped.scanned_at,
    'expires_at', stamped.expires_at
  );
end;
$function$;

-- The order path: every dine-in order carries the session it was placed on, and a session
-- past its hour cannot take one. A trigger rather than a function body, because this has
-- to hold for every way an order is written.
create or replace function public.orders_refuse_expired_table_session()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  session_row public.table_sessions;
begin
  if new.table_session_id is null then
    return new;
  end if;
  select * into session_row from public.table_sessions s where s.id = new.table_session_id;
  if not found or session_row.status <> 'open' then
    raise exception 'Table session is closed';
  end if;
  if session_row.expires_at is not null and session_row.expires_at <= now() then
    raise exception 'Table session expired';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_orders_refuse_expired_table_session on public.orders;
create trigger trg_orders_refuse_expired_table_session
  before insert on public.orders
  for each row execute function public.orders_refuse_expired_table_session();

revoke all on function public.orders_refuse_expired_table_session() from public, anon, authenticated;

-- The board keeps the table in front of staff - there may be an unpaid order on it - and
-- now says whether its hour has passed, so nobody expects a guest to be able to order.
create or replace function public.list_open_tables(p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  result jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

  select coalesce(jsonb_agg(row_json order by table_number), '[]'::jsonb)
    into result
  from (
    select s.table_number,
           jsonb_build_object(
             'table_number', s.table_number,
             'session_id', s.id,
             'opened_at', s.opened_at,
             'scanned_at', s.scanned_at,
             'expires_at', s.expires_at,
             'session_expired', (s.expires_at is not null and s.expires_at <= now()),
             'orders_count', coalesce(o.orders_count, 0),
             'orders_total', coalesce(o.orders_total, 0)
           ) as row_json
      from public.table_sessions s
      left join (
        select o.table_number, count(*) as orders_count, sum(o.total_amount) as orders_total
          from public.orders o
         where o.shop_id = p_shop_id
           and o.table_number is not null
           and o.status <> 'completed'
         group by o.table_number
      ) o on o.table_number = s.table_number
     where s.shop_id = p_shop_id and s.status = 'open'
  ) t;

  return result;
end;
$function$;
