-- A scan after the hour starts a new visit on that table.
--
-- The hour belongs to the guest's visit, not to the table's day: when it runs out the old
-- session is closed and a scan of the same card opens the next one with a fresh hour. Staff
-- closing a table still ends it for good - a scan cannot open a table nobody opened, and
-- this only replaces a session that ran out of time while the table was still open.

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
  renewed boolean := false;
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
   order by s.opened_at desc
   limit 1;
  if not found then raise exception 'Table is closed:%', table_row.table_number; end if;

  if existing.expires_at is not null and existing.expires_at <= now() then
    -- The hour is over. The visit that ran out is closed here, and this scan starts the
    -- next one, with its own hour, so a guest still sitting there is one scan away from
    -- ordering again and the old session can never take another order.
    update public.table_sessions
       set status = 'closed', closed_at = now()
     where id = existing.id;
    insert into public.table_sessions (shop_id, table_number, scanned_at, expires_at)
    values (table_row.shop_id, table_row.table_number, now(), now() + interval '1 hour')
    returning * into stamped;
    renewed := true;
  else
    update public.table_sessions
       set scanned_at = coalesce(scanned_at, now()),
           expires_at = coalesce(expires_at, coalesce(scanned_at, now()) + interval '1 hour')
     where id = existing.id
    returning * into stamped;
  end if;

  return jsonb_build_object(
    'session_id', stamped.id,
    'shop_id', table_row.shop_id,
    'table_number', table_row.table_number,
    'opened_at', stamped.opened_at,
    'scanned_at', stamped.scanned_at,
    'expires_at', stamped.expires_at,
    'renewed', renewed
  );
end;
$function$;
