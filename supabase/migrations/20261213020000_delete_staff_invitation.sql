-- The owner can take a row out of the invitation log, including one that was cancelled or
-- already used. The log is his record of who he invited; a line he does not want any more
-- is his to remove. Only the shop's owner/admin, and only rows of that shop.
create or replace function public.delete_staff_invitation(p_shop text, p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  select m.role into v_role
    from public.shop_members m
   where m.shop_id = p_shop and m.user_id = v_uid;
  if v_role is null or v_role not in ('owner', 'admin') then
    raise exception 'Not allowed for this shop';
  end if;
  delete from staff_private.invitations i where i.id = p_id and i.shop_id = p_shop;
end;
$$;

grant execute on function public.delete_staff_invitation(text, uuid) to authenticated;
