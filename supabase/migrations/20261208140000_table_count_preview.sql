-- Lowering the table count deletes the tables above it, and a deleted table takes its
-- QR code with it. That is too much to happen on a silent save: the page asks first,
-- naming the tables that would go and the ones held back because someone is sitting
-- at them. This function answers that question without writing anything.

create or replace function public.admin_table_count_preview(p_shop_id text, p_count integer)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $$
declare
  v_current integer;
  v_delete integer[] := '{}';
  v_kept integer[] := '{}';
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  if p_count is null or p_count < 0 or p_count > 200 then
    raise exception 'Table count must be between 0 and 200';
  end if;
  if not exists (select 1 from public.shops s where s.id = p_shop_id) then
    raise exception 'Unknown shop';
  end if;

  select count(*) into v_current from public.shop_tables t where t.shop_id = p_shop_id;

  with above as (
    select t.table_number,
           exists (
             select 1 from public.table_sessions s
              where s.shop_id = t.shop_id
                and s.table_number = t.table_number
                and s.status = 'open'
           ) as in_use
      from public.shop_tables t
     where t.shop_id = p_shop_id
       and t.table_number > p_count
  )
  select coalesce(array_agg(table_number order by table_number) filter (where not in_use), '{}'),
         coalesce(array_agg(table_number order by table_number) filter (where in_use), '{}')
    into v_delete, v_kept
    from above;

  return jsonb_build_object(
    'current', v_current,
    'count', p_count,
    'to_delete', v_delete,
    'kept_open', v_kept
  );
end;
$$;
revoke all on function public.admin_table_count_preview(text, integer) from public, anon;
grant execute on function public.admin_table_count_preview(text, integer) to authenticated;
