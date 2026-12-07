-- Tables are the owner's or the manager's to open and close.
--
-- A barista works the counter and the queue; seating guests on a table and ending a
-- visit is the owner's or the manager's call, the same rule admin_set_table_count
-- already follows. The tables page already hides these controls from a barista; this
-- makes the server say the same thing if it is called directly.
--
-- Also: a guest who scans a closed table gets the table number back with the refusal,
-- so the closed screen can say which table it is.

create or replace function public.staff_open_table(p_shop_id text, p_table_number integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  existing public.table_sessions;
  created public.table_sessions;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);
  -- ...body unchanged below...
  if not exists (
    select 1 from public.shop_tables t
     where t.shop_id = p_shop_id and t.table_number = p_table_number
  ) then
    raise exception 'Unknown table';
  end if;

  select * into existing
    from public.table_sessions s
   where s.shop_id = p_shop_id and s.table_number = p_table_number and s.status = 'open'
   limit 1;

  if found then
    return jsonb_build_object(
      'table_number', p_table_number, 'session_id', existing.id,
      'opened_at', existing.opened_at, 'already_open', true
    );
  end if;

  begin
    insert into public.table_sessions (shop_id, table_number)
    values (p_shop_id, p_table_number)
    returning * into created;
  exception when unique_violation then
    select * into created
      from public.table_sessions s
     where s.shop_id = p_shop_id and s.table_number = p_table_number and s.status = 'open'
     limit 1;
  end;

  return jsonb_build_object(
    'table_number', p_table_number, 'session_id', created.id,
    'opened_at', created.opened_at, 'already_open', false
  );
end;
$function$;

create or replace function public.close_table_session(p_shop_id text, p_table_number integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  closed_id uuid;
  closed_at_ts timestamptz := now();
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  update public.table_sessions s
     set status = 'closed', closed_at = closed_at_ts
   where s.shop_id = p_shop_id
     and s.table_number = p_table_number
     and s.status = 'open'
  returning s.id into closed_id;

  return jsonb_build_object(
    'table_number', p_table_number,
    'closed', closed_id is not null,
    'session_id', closed_id,
    'closed_at', closed_at_ts
  );
end;
$function$;
