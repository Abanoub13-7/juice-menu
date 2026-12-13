-- The shop's own account, for the door that names it.
--
-- The hub used to label the signed-in user as «صاحب المحل», which named the platform
-- owner as the owner of any shop he walked into. The owner's address lives in
-- auth.users, reachable only through a server function, and staff_list needs shop
-- membership - which a platform admin does not have. This returns that one address to
-- the two people entitled to it: the shop's own owner/admin, and the platform admin
-- (no second step needed, because it is a single address he already administers).

create or replace function public.shop_owner_email(p_shop_id text)
returns text
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_email text;
begin
  if not (public.am_i_platform_admin() or exists (
    select 1 from public.shop_members m
    where m.shop_id = p_shop_id and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  )) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select u.email::text into v_email
  from public.shop_members m
  join auth.users u on u.id = m.user_id
  where m.shop_id = p_shop_id and m.role = 'owner'
  order by m.created_at
  limit 1;

  return v_email;
end;
$function$;

revoke all on function public.shop_owner_email(text) from public;
grant execute on function public.shop_owner_email(text) to authenticated;
