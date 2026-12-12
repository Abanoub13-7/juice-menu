-- Every outcome of approving or revoking an invitation says what happened.
--
-- The console used to show nothing when a decision failed: a duplicate membership threw
-- a raw constraint error and the card stayed on «في انتظار تأكيدك». Each refusal now has
-- its own sentence, and an account that is already a member is a refusal with a reason
-- rather than a duplicate key.

create or replace function public.decide_staff_invitation(p_shop text,p_id uuid,p_approve boolean) returns void
language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare i staff_private.invitations; v_role text;
begin
  perform public.assert_staff_invite_owner(p_shop);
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
