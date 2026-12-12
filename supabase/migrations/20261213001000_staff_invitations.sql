-- A WhatsApp link is a claim capability, not proof of identity, and never creates access.
create schema if not exists staff_private;
revoke all on schema staff_private from public, anon, authenticated, service_role;
create table staff_private.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique,
  shop_id text not null references public.shops(id) on delete cascade,
  name text not null,
  phone text not null,
  role text not null check (role in ('barista','admin')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  claimed_by uuid,
  claimed_email text,
  claimed_at timestamptz,
  approved_at timestamptz,
  revoked_at timestamptz
);
create index staff_invitations_shop_created on staff_private.invitations (shop_id, created_at desc);
alter table staff_private.invitations enable row level security;
revoke all on staff_private.invitations from public, anon, authenticated, service_role;

create function public.assert_staff_invite_owner(p_shop text) returns void
language plpgsql security definer set search_path=pg_catalog,public,auth as $$
begin
  if not coalesce(public.shop_is_serving(p_shop),false) or not exists (
    select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid() and m.role='owner'
  ) then raise exception 'Not allowed'; end if;
end;
$$;
revoke all on function public.assert_staff_invite_owner(text) from public,anon,authenticated,service_role;

create function public.create_staff_invitation(p_shop text,p_name text,p_phone text,p_role text,p_token uuid)
returns timestamptz language plpgsql security definer set search_path=pg_catalog,public,extensions,auth as $$
declare v_phone text; v_expires timestamptz;
begin
  perform public.assert_staff_invite_owner(p_shop);
  v_phone := public.normalize_egyptian_mobile(p_phone);
  if coalesce(char_length(btrim(p_name)),0) not between 2 and 80 or p_token is null or
    not coalesce(v_phone ~ '^01[0125][0-9]{8}$',false) or substr(v_phone,3) ~ '^(.)\1{8}$'
    or p_role is null or p_role not in ('barista','admin') then raise exception 'Invalid invitation'; end if;
  perform pg_advisory_xact_lock(hashtext('staff-invite:' || p_shop));
  if (select count(*) from staff_private.invitations i where i.shop_id=p_shop and i.created_at>now()-interval '1 hour') >= 20
    then raise exception 'Too many invitations'; end if;
  if exists(select 1 from staff_private.invitations i where i.shop_id=p_shop and i.phone=v_phone
    and i.revoked_at is null and i.approved_at is null and i.expires_at>now())
    then raise exception 'An active invitation exists'; end if;
  insert into staff_private.invitations(token_hash,shop_id,name,phone,role,created_by)
    values(digest(p_token::text,'sha256'),p_shop,btrim(p_name),v_phone,p_role,auth.uid()) returning expires_at into v_expires;
  return v_expires;
end;
$$;

create function public.list_staff_invitations(p_shop text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  perform public.assert_staff_invite_owner(p_shop);
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select id,name,phone,role,created_at,expires_at,claimed_email,
      case when approved_at is not null then 'activated' when revoked_at is not null then 'revoked'
           when expires_at<=now() then 'expired' when claimed_at is not null then 'waiting' else 'invited' end as status
    from staff_private.invitations where shop_id=p_shop order by created_at desc limit 100
  ) x),'[]'::jsonb);
end;
$$;

create function public.claim_staff_invitation(p_shop text,p_token uuid) returns text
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

create function public.decide_staff_invitation(p_shop text,p_id uuid,p_approve boolean) returns void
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
  -- This must never silently change an existing member's role.
  insert into public.shop_members(shop_id,user_id,role) values(p_shop,i.claimed_by,i.role);
  update staff_private.invitations set approved_at=now() where id=i.id;
end;
$$;

revoke all on function public.create_staff_invitation(text,text,text,text,uuid),public.list_staff_invitations(text),
  public.claim_staff_invitation(text,uuid),public.decide_staff_invitation(text,uuid,boolean) from public,anon,service_role;
grant execute on function public.create_staff_invitation(text,text,text,text,uuid),public.list_staff_invitations(text),
  public.claim_staff_invitation(text,uuid),public.decide_staff_invitation(text,uuid,boolean) to authenticated;

-- Do not let old console clients skip invitation approval.
revoke execute on function public.staff_add(text,text,text) from authenticated, anon, public;
