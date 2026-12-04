-- 20261204211500_staff_list_email_cast.sql
--
-- Fixes a run-time type error found on production right after 20261204210000 was applied.
--
-- staff_list declares its second output column as `email text`, but it selected
-- auth.users.email, which is character varying(255) in the real Supabase auth schema.
-- PL/pgSQL refuses that when the query first runs, so the function raised for every caller:
--
--   ERROR: 42804: structure of query does not match function result type
--   DETAIL: Returned type character varying(255) does not match expected type text in column 2
--
-- The local test database declared auth.users.email as text, which is why the local tests
-- passed. Everything here is identical to 20261204210000 except the ::text cast.
--
-- Safe to apply on its own: create or replace, no data change, no dependency on the
-- frontend. Idempotent, so re-running it is harmless.

create or replace function public.staff_list(p_shop_id text)
returns table (user_id uuid, email text, role text, member_since timestamptz)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  return query
    select m.user_id, u.email::text, m.role, m.created_at
    from public.shop_members m
    left join auth.users u on u.id = m.user_id
    where m.shop_id = p_shop_id
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.email;
end;
$function$;

revoke all on function public.staff_list(text) from public, anon;
grant execute on function public.staff_list(text) to authenticated, service_role;
