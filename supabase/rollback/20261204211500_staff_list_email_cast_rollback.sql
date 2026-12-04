-- Rollback for 20261204211500_staff_list_email_cast.sql
-- Restores staff_list exactly as 20261204210000 defined it (no ::text cast).
-- Note: that version fails on production with "structure of query does not match function
-- result type" because auth.users.email is varchar(255). Roll back only if the cast itself
-- turns out to be wrong, not to undo a working fix.

create or replace function public.staff_list(p_shop_id text)
returns table (user_id uuid, email text, role text, member_since timestamptz)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  return query
    select m.user_id, u.email, m.role, m.created_at
    from public.shop_members m
    left join auth.users u on u.id = m.user_id
    where m.shop_id = p_shop_id
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.email;
end;
$function$;

revoke all on function public.staff_list(text) from public, anon;
grant execute on function public.staff_list(text) to authenticated, service_role;
