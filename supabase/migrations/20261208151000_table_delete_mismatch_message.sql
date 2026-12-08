-- Deleting a table takes its QR code with it, so the delete must be named, not inferred.
--
-- The page already asks the owner which tables would go. This makes the server hold
-- the same line: a save may only remove the tables the caller names, and the set it
-- would remove has to be exactly the set it was given. A bare count that would delete
-- anything is refused instead of trusted, so a replay or a direct call cannot remove a
-- table the owner never saw.

drop function if exists public.admin_set_table_count(text, integer);

create or replace function public.admin_set_table_count(
  p_shop_id text,
  p_count integer,
  p_confirm_delete integer[] default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  removed integer := 0;
  v_limit integer;
  v_would integer[] := '{}';
  v_kept integer[] := '{}';
  v_confirm integer[] := '{}';
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  if p_count is null or p_count < 0 or p_count > 200 then
    raise exception 'Table count must be between 0 and 200';
  end if;

  if not exists (select 1 from public.shops s where s.id = p_shop_id) then
    raise exception 'Unknown shop';
  end if;

  v_limit := public.shop_table_ceiling(p_shop_id);

  -- The platform's number is a ceiling, not a suggestion: refuse and say which one.
  if p_count > v_limit then
    raise exception 'table_limit:%', v_limit;
  end if;

  -- What this save would remove, by the same rule the page shows: above the new
  -- count, and nobody sitting at it. A seated table is never removed.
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
    into v_would, v_kept
    from above;

  select coalesce(array_agg(distinct x order by x), '{}') into v_confirm
    from unnest(coalesce(p_confirm_delete, '{}')) as x;

  -- The named set has to be exactly what would go. Anything else is refused whole,
  -- before a single row is written.
  if v_confirm <> v_would then
    -- Nothing named: the caller sent a bare count that would delete tables.
    if cardinality(v_confirm) = 0 then
      raise exception 'table_delete_unconfirmed:%', cardinality(v_would);
    end if;
    -- Something named, but not the set that would actually go.
    raise exception 'table_delete_mismatch';
  end if;

  insert into public.shop_tables (shop_id, table_number)
  select p_shop_id, n from generate_series(1, p_count) as n
  on conflict (shop_id, table_number) do nothing;

  -- Remove exactly the tables that were named and confirmed.
  with gone as (
    delete from public.shop_tables t
     where t.shop_id = p_shop_id
       and t.table_number = any (v_confirm)
       and not exists (
         select 1 from public.table_sessions s
          where s.shop_id = t.shop_id
            and s.table_number = t.table_number
            and s.status = 'open'
       )
    returning 1
  )
  select count(*) into removed from gone;

  return jsonb_build_object(
    'count', p_count,
    'removed', removed,
    'deleted', to_jsonb(v_confirm),
    'kept_open', to_jsonb(v_kept),
    'limit', v_limit
  );
end;
$function$;
