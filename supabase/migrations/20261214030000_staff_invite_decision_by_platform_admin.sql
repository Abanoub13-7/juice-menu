-- The platform admin answers a shop owner's problem end to end: approving a person into a
-- shop, cancelling an invitation and removing a line from the log are his too. The gate is
-- platform_admin_verified (the same two-step gate as the rest of the platform surface), and
-- it is checked here, not inside assert_staff_invite_owner, so a shop-level member who is
-- neither the owner nor a platform admin keeps exactly the access it has today.
create or replace function public.decide_staff_invitation(p_shop text,p_id uuid,p_approve boolean) returns void
language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare i staff_private.invitations; v_role text;
begin
  if not coalesce(public.platform_admin_verified(),false) then
    perform public.assert_staff_invite_owner(p_shop);
  end if;
  select * into i from staff_private.invitations a where a.id=p_id and a.shop_id=p_shop for update;
  if not found then raise exception 'Invitation not found'; end if;
  if p_approve is null then raise exception 'Invitation unavailable'; end if;
  if i.revoked_at is not null then raise exception 'Invitation revoked'; end if;
  if i.approved_at is not null then raise exception 'Invitation already approved'; end if;
  if i.expires_at<=now() then raise exception 'Invitation expired'; end if;
  if not p_approve then
    update staff_private.invitations set revoked_at=now() where id=i.id;
    return;
  end if;
  if i.claimed_by is null then raise exception 'Invitation not claimed'; end if;
  if not exists (select 1 from auth.users u where u.id=i.claimed_by
    and u.email_confirmed_at is not null and u.email=i.claimed_email) then
    raise exception 'Invitation not claimed';
  end if;
  if i.email is not null and lower(i.claimed_email) <> i.email then raise exception 'Invitation is for another account'; end if;
  select m.role into v_role from public.shop_members m where m.shop_id=p_shop and m.user_id=i.claimed_by;
  if v_role is not null then raise exception 'Already a member with the role %', v_role; end if;
  -- This must never silently change an existing member's role.
  insert into public.shop_members(shop_id,user_id,role) values(p_shop,i.claimed_by,i.role);
  update staff_private.invitations set approved_at=now() where id=i.id;
end;
$$;

-- The log is his record of who he invited; a line he does not want any more is his to remove,
-- including one that was cancelled or already used. The platform admin does the same, for the
-- same reason: a shop owner writes in with a problem and the platform is the one that answers.
create or replace function public.delete_staff_invitation(p_shop text, p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  if not coalesce(public.platform_admin_verified(),false) then
    select m.role into v_role
      from public.shop_members m
     where m.shop_id = p_shop and m.user_id = v_uid;
    if v_role is null or v_role not in ('owner', 'admin') then
      raise exception 'Not allowed for this shop';
    end if;
  end if;
  delete from staff_private.invitations i where i.id = p_id and i.shop_id = p_shop;
end;
$$;

grant execute on function public.delete_staff_invitation(text, uuid) to authenticated;
