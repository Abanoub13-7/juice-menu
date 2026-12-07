-- The platform owner sets each shop's table limit; the shop works under it.
--
-- Two separate numbers live here now:
--   shops.table_limit   the ceiling the platform sets, NULL until it sets one;
--   shop_tables rows    the count the shop actually uses (admin_set_table_count).
-- The shop may use anything from 0 up to the ceiling. Asking for more is refused
-- with a message the tables page shows as written, never clamped silently.
-- Lowering the ceiling deletes nothing: a table with guests on it keeps working
-- until it empties, exactly as lowering the shop's own count already does.

alter table public.shops
  add column if not exists table_limit integer;

alter table public.shops
  drop constraint if exists shops_table_limit_range;

alter table public.shops
  add constraint shops_table_limit_range
  check (table_limit is null or (table_limit >= 0 and table_limit <= 200));

comment on column public.shops.table_limit is
  'Most tables this shop may have, set by the platform. NULL means no ceiling has been set yet.';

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

  select s.table_limit into v_limit from public.shops s where s.id = p_shop_id;
  v_found := found;
  if not v_found then
    raise exception 'Unknown shop';
  end if;

  -- The platform's number is a ceiling, not a suggestion: refuse and say which one.
  if v_limit is not null and p_count > v_limit then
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

-- What the tables page shows next to the count: the ceiling, or null when the
-- platform has not set one.
create or replace function public.admin_table_limit(p_shop_id text)
 returns integer
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_limit integer;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin', 'barista']);
  select s.table_limit into v_limit from public.shops s where s.id = p_shop_id;
  return v_limit;
end;
$function$;

-- Setting the ceiling: the platform's own handle, never the shop's.
create or replace function public.platform_set_table_limit(p_shop_id text, p_limit integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_count integer;
begin
  perform public.assert_platform_admin();

  if p_limit is null or p_limit < 0 or p_limit > 200 then
    raise exception 'Table limit must be between 0 and 200';
  end if;
  if not exists (select 1 from public.shops s where s.id = p_shop_id) then
    raise exception 'Unknown shop';
  end if;

  update public.shops set table_limit = p_limit where id = p_shop_id;

  select count(*) into v_count from public.shop_tables t where t.shop_id = p_shop_id;
  return jsonb_build_object('limit', p_limit, 'count', v_count);
end;
$function$;

grant execute on function public.admin_table_limit(text) to authenticated;
grant execute on function public.admin_table_limit(text) to service_role;
grant execute on function public.platform_set_table_limit(text, integer) to authenticated;
grant execute on function public.platform_set_table_limit(text, integer) to service_role;
