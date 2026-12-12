-- A staff invitation now names the email the person will sign in with.
--
-- The provider mints an activation link for an address, not for a phone, so the owner
-- enters that address when they invite someone. It becomes the person's sign-in id and
-- the invitation is bound to it: only that confirmed account can claim the invitation,
-- so a forwarded link is useless to anyone else. The phone stays the owner's contact
-- field and is never a login.

alter table staff_private.invitations add column if not exists email text;

create or replace function public.create_staff_invitation(p_shop text,p_name text,p_phone text,p_role text,p_token uuid,p_email text)
returns timestamptz language plpgsql security definer set search_path=pg_catalog,public,extensions,auth as $$
declare v_phone text; v_email text; v_expires timestamptz;
begin
  perform public.assert_staff_invite_owner(p_shop);
  v_phone := public.normalize_egyptian_mobile(p_phone);
  v_email := lower(btrim(coalesce(p_email,'')));
  if coalesce(char_length(btrim(p_name)),0) not between 2 and 80 or p_token is null or
    not coalesce(v_phone ~ '^01[0125][0-9]{8}$',false) or substr(v_phone,3) ~ '^(.)\1{8}$'
    or v_email !~ '^[^@[:space:]]{1,64}@[^@[:space:]]{1,190}\.[a-z]{2,}$'
    or p_role is null or p_role not in ('barista','admin') then raise exception 'Invalid invitation'; end if;
  perform pg_advisory_xact_lock(hashtext('staff-invite:' || p_shop));
  if (select count(*) from staff_private.invitations i where i.shop_id=p_shop and i.created_at>now()-interval '1 hour') >= 20
    then raise exception 'Too many invitations'; end if;
  if exists(select 1 from staff_private.invitations i where i.shop_id=p_shop and i.phone=v_phone
    and i.revoked_at is null and i.approved_at is null and i.expires_at>now())
    then raise exception 'An active invitation exists'; end if;
  insert into staff_private.invitations(token_hash,shop_id,name,phone,role,created_by,email)
    values(digest(p_token::text,'sha256'),p_shop,btrim(p_name),v_phone,p_role,auth.uid(),v_email) returning expires_at into v_expires;
  return v_expires;
end;
$$;

create or replace function public.list_staff_invitations(p_shop text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  perform public.assert_staff_invite_owner(p_shop);
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select id,name,phone,email,role,created_at,expires_at,claimed_email,
      case when approved_at is not null then 'activated' when revoked_at is not null then 'revoked'
           when expires_at<=now() then 'expired' when claimed_at is not null then 'waiting' else 'invited' end as status
    from staff_private.invitations where shop_id=p_shop order by created_at desc limit 100
  ) x),'[]'::jsonb);
end;
$$;

create or replace function public.claim_staff_invitation(p_shop text,p_token uuid) returns text
language plpgsql security definer set search_path=pg_catalog,public,extensions,auth as $$
declare i staff_private.invitations; v_uid uuid:=auth.uid(); v_email text;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  select u.email into v_email from auth.users u where u.id=v_uid and u.email_confirmed_at is not null;
  if nullif(v_email,'') is null then raise exception 'Confirmed email required'; end if;
  select * into i from staff_private.invitations a where a.shop_id=p_shop
    and a.token_hash=digest(p_token::text,'sha256') for update;
  if not found or i.revoked_at is not null or (i.claimed_by is not null and i.claimed_by<>v_uid)
    then raise exception 'Invitation unavailable'; end if;
  -- The invitation names one person by their sign-in address: another account that
  -- receives the link cannot use it.
  if i.email is not null and lower(v_email) <> i.email then raise exception 'Invitation is for another account'; end if;
  if i.approved_at is not null and i.claimed_by=v_uid then
    if exists(select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=v_uid) then return 'activated'; end if;
    raise exception 'Invitation unavailable';
  end if;
  if i.expires_at<=now() or not coalesce(public.shop_is_serving(p_shop),false)
    then raise exception 'Invitation unavailable'; end if;
  if i.claimed_by=v_uid then return 'waiting'; end if;
  update staff_private.invitations set claimed_by=v_uid,claimed_email=v_email,claimed_at=now() where id=i.id;
  return 'waiting';
end;
$$;

create or replace function public.decide_staff_invitation(p_shop text,p_id uuid,p_approve boolean) returns void
language plpgsql security definer set search_path=pg_catalog,public,auth as $$
declare i staff_private.invitations;
begin
  perform public.assert_staff_invite_owner(p_shop);
  select * into i from staff_private.invitations a where a.id=p_id and a.shop_id=p_shop for update;
  if not found or i.revoked_at is not null or i.approved_at is not null or i.expires_at<=now()
     or p_approve is null then raise exception 'Invitation unavailable'; end if;
  if not p_approve then
    update staff_private.invitations set revoked_at=now() where id=i.id;
    return;
  end if;
  if i.claimed_by is null or not exists (select 1 from auth.users u where u.id=i.claimed_by
    and u.email_confirmed_at is not null and u.email=i.claimed_email) then raise exception 'Invitation not claimed'; end if;
  if i.email is not null and lower(i.claimed_email) <> i.email then raise exception 'Invitation is for another account'; end if;
  -- This must never silently change an existing member's role.
  insert into public.shop_members(shop_id,user_id,role) values(p_shop,i.claimed_by,i.role);
  update staff_private.invitations set approved_at=now() where id=i.id;
end;
$$;

revoke all on function public.create_staff_invitation(text,text,text,text,uuid,text) from public,anon,service_role;
grant execute on function public.create_staff_invitation(text,text,text,text,uuid,text) to authenticated;
-- The older signature had no email: a client using it must not create an unbound invite.
revoke all on function public.create_staff_invitation(text,text,text,text,uuid) from public,anon,authenticated,service_role;
