-- A person who was invited could not find their invitation after signing in.
--
-- The invitation was a link with a token in it, and nothing else. Sign in on the phone
-- instead of through the link - or reload the page halfway through - and the account has
-- no shop yet, so the login screen told them to go and ask the platform owner, who is not
-- the person who approves them. The only way back was the WhatsApp message, forever.
--
-- The invitation already names the email it is for, and only that confirmed account can
-- claim it, so the account itself is enough to find it again. Nothing here creates access:
-- a claim still waits for the shop owner's approval, exactly like the link does.

create or replace function public.my_staff_invitations() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  select lower(u.email) into v_email
    from auth.users u
   where u.id = v_uid and u.email_confirmed_at is not null;
  if nullif(v_email, '') is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(x order by x.created_at desc)
      from (
        select i.id, i.shop_id, s.name_ar, s.name_en, i.role, i.created_at, i.expires_at,
          case when i.approved_at is not null then 'activated'
               when i.claimed_at is not null then 'waiting'
               else 'invited' end as status
          from staff_private.invitations i
          join public.shops s on s.id = i.shop_id
         where i.email = v_email
           and i.revoked_at is null
           and i.expires_at > now()
           and (i.claimed_by is null or i.claimed_by = v_uid)
         order by i.created_at desc
         limit 10
      ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.claim_my_staff_invitation(p_shop text, p_id uuid) returns text
language plpgsql security definer set search_path = pg_catalog, public, extensions, auth as $$
declare
  i staff_private.invitations;
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  select u.email into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if nullif(v_email, '') is null then raise exception 'Confirmed email required'; end if;
  select * into i from staff_private.invitations a
   where a.id = p_id and a.shop_id = p_shop
   for update;
  if not found or i.revoked_at is not null or (i.claimed_by is not null and i.claimed_by <> v_uid)
    then raise exception 'Invitation unavailable'; end if;
  -- The same binding the link has: the invitation names one sign-in address, and only
  -- that confirmed account can use it.
  if i.email is null or lower(v_email) <> i.email then raise exception 'Invitation is for another account'; end if;
  if i.approved_at is not null and i.claimed_by = v_uid then
    if exists(select 1 from public.shop_members m where m.shop_id = p_shop and m.user_id = v_uid) then return 'activated'; end if;
    raise exception 'Invitation unavailable';
  end if;
  if i.expires_at <= now() or not coalesce(public.shop_is_serving(p_shop), false)
    then raise exception 'Invitation unavailable'; end if;
  if i.claimed_by = v_uid then return 'waiting'; end if;
  update staff_private.invitations set claimed_by = v_uid, claimed_email = v_email, claimed_at = now() where id = i.id;
  return 'waiting';
end;
$$;

revoke all on function public.my_staff_invitations(), public.claim_my_staff_invitation(text, uuid)
  from public, anon, service_role;
grant execute on function public.my_staff_invitations(), public.claim_my_staff_invitation(text, uuid)
  to authenticated;
