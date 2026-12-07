-- A guest who scans a closed table gets its number back with the refusal, so the
-- closed screen can say which table it is instead of «الطاولة دي».

-- The closed refusal now names the table, so the screen can print its number.
create or replace function public.open_table_session_by_token(p_token uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  table_row public.shop_tables;
  existing public.table_sessions;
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
  return jsonb_build_object(
    'session_id', existing.id,
    'shop_id', table_row.shop_id,
    'table_number', table_row.table_number,
    'opened_at', existing.opened_at
  );
end;
$function$;
