-- What is waiting for this account in this shop, when it is not a member yet.
--
-- The board used to answer a non-member with a load error, which reads as a broken
-- screen instead of "the owner has not confirmed you". This returns the one thing the
-- person needs to hear: whether their invitation is waiting on the owner, still
-- unclaimed, expired, revoked, or not there at all. It only ever answers about the
-- caller's own confirmed email.
create or replace function public.my_invitation_state(p_shop text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_shop uuid;
  r record;
begin
  if v_uid is null then raise exception 'Sign in required'; end if;
  select lower(u.email) into v_email
    from auth.users u
   where u.id = v_uid and u.email_confirmed_at is not null;
  if nullif(v_email, '') is null then
    return jsonb_build_object('state', 'no_email');
  end if;
  select s.id into v_shop
    from public.shops s
   where s.id::text = p_shop
   limit 1;
  if v_shop is null then
    return jsonb_build_object('state', 'no_shop');
  end if;
  select i.id, i.role, i.claimed_at, i.approved_at, i.revoked_at, i.expires_at
    into r
    from staff_private.invitations i
   where i.shop_id = v_shop
     and i.email = v_email
   order by i.created_at desc
   limit 1;
  if r.id is null then
    return jsonb_build_object('state', 'none');
  end if;
  return jsonb_build_object(
    'state', case
               when r.approved_at is not null then 'approved'
               when r.revoked_at is not null then 'revoked'
               when r.expires_at <= now() then 'expired'
               when r.claimed_at is not null then 'waiting'
               else 'invited'
             end,
    'role', r.role,
    'expires_at', r.expires_at
  );
end;
$$;

grant execute on function public.my_invitation_state(text) to authenticated;
