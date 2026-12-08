-- His ruling on tables, 2026-12-08:
--
-- 1. Ten tables is the ceiling for every shop by default. A shop that never had one
--    set works under 10, the same as a shop the platform set to 10.
-- 2. Only the platform owner changes a ceiling. A shop works under it: the owner or
--    manager picks how many tables the shop actually uses, up to that line.
-- 3. Baristas open and close tables again. That was the owner/manager's job after
--    2a24e5c; he has ruled it back to the whole counter staff, and nothing else from
--    that migration changes.

-- The ceiling as everyone should read it: what the platform set, or ten.
create or replace function public.shop_table_ceiling(p_shop_id text)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select s.table_limit from public.shops s where s.id = p_shop_id), 10);
$$;
revoke all on function public.shop_table_ceiling(text) from public, anon;
grant execute on function public.shop_table_ceiling(text) to authenticated;

-- The shop's own screen asks for this: the line it may not cross.
create or replace function public.admin_table_limit(p_shop_id text)
 returns integer
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);
  return public.shop_table_ceiling(p_shop_id);
end;
$function$;

create or replace function public.admin_set_table_count(p_shop_id text, p_count integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  removed integer := 0;
  v_limit integer;
  v_found boolean;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  if p_count is null or p_count < 0 or p_count > 200 then
    raise exception 'Table count must be between 0 and 200';
  end if;

  select public.shop_table_ceiling(p_shop_id) into v_limit;
  perform 1 from public.shops s where s.id = p_shop_id;
  v_found := found;
  if not v_found then
    raise exception 'Unknown shop';
  end if;

  -- The platform's number is a ceiling, not a suggestion: refuse and say which one.
  if p_count > v_limit then
    raise exception 'table_limit:%', v_limit;
  end if;

  insert into public.shop_tables (shop_id, table_number)
  select p_shop_id, n from generate_series(1, p_count) as n
  on conflict (shop_id, table_number) do nothing;

  -- A table that is in use right now is never removed, even when the owner
  -- lowers the count: its guests are still sitting at it.
  with gone as (
    delete from public.shop_tables t
     where t.shop_id = p_shop_id
       and t.table_number > p_count
       and not exists (
         select 1 from public.table_sessions s
          where s.shop_id = t.shop_id and s.table_number = t.table_number and s.status = 'open'
       )
    returning 1
  )
  select count(*) into removed from gone;

  return jsonb_build_object('count', p_count, 'removed', removed, 'limit', v_limit);
end;
$function$;

-- Baristas seat guests and end the visit: the counter runs the room.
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
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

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
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);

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

-- The platform's own view of a shop's tables: what was set (or nothing), the line in
-- force, and how many tables the shop actually uses. So the page can say "10 (افتراضي)"
-- instead of pretending somebody chose it.
create or replace function public.platform_table_limit(p_shop_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  raw integer;
  v_count integer;
begin
  perform public.assert_platform_admin();
  select s.table_limit into raw from public.shops s where s.id = p_shop_id;
  if not found then
    raise exception 'Unknown shop';
  end if;
  select count(*) into v_count from public.shop_tables t where t.shop_id = p_shop_id;
  return jsonb_build_object(
    'limit', raw,
    'ceiling', coalesce(raw, 10),
    'is_default', raw is null,
    'count', v_count
  );
end;
$$;
revoke all on function public.platform_table_limit(text) from public, anon;
grant execute on function public.platform_table_limit(text) to authenticated;
