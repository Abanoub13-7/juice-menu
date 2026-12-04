-- Platform admins open every shop as if they were its manager.
--
-- assert_shop_member is the single guard behind every shop-scoped RPC: the menu
-- reads and writes, the staff list/add/remove/set-role calls, and the order
-- lists. Relaxing it here makes the platform admin work on any shop without
-- touching each function, and leaves shop logins exactly as they were: they
-- still need their shop_members row with one of the requested roles.
--
-- Read before applying: this gives the platform admin the same powers a shop
-- owner has inside every shop, writes included (menu edits, prices, staff
-- changes, order status). If the platform admin should only look, this is the
-- wrong migration and the read RPCs need their own narrow grant instead.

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

  -- The platform admin is the one login that belongs to the platform, not to a
  -- single shop, so the membership row is not the right test for it.
  if public.am_i_platform_admin() then
    return;
  end if;

  if not exists (
    select 1
    from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  ) then
    -- One message for every case: not a member, or a member with a lower role.
    -- It never says whether the shop exists.
    raise exception 'Not allowed for this shop';
  end if;
end;
$function$;
