-- Rollback for 20261204234500_platform_admin_shop_access.sql
-- Puts assert_shop_member back to membership-only, so the platform admin loses
-- shop access again (the shop pages then answer "Not allowed for this shop").

create or replace function public.assert_shop_member(
  p_shop_id text,
  p_roles text[] default array['owner', 'admin', 'barista']
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    raise exception 'Not allowed for this shop';
  end if;
end;
$function$;
