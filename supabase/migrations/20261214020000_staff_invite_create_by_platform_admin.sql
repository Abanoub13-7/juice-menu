-- The platform admin creates an invitation on any shop, the same way staff_list already lets
-- him read a shop's team. The gate is platform_admin_verified, so it is the same two-step
-- gate as the rest of the platform surface, and it is checked here rather than inside
-- assert_staff_invite_owner: that helper also guards approving and deleting an invitation,
-- and those two stay with the shop's own owner until he says otherwise.
create or replace function public.create_staff_invitation(p_shop text,p_name text,p_phone text,p_role text,p_token uuid,p_email text)
returns timestamptz language plpgsql security definer set search_path=pg_catalog,public,extensions,auth as $$
declare v_phone text; v_email text; v_expires timestamptz;
begin
  if not coalesce(public.platform_admin_verified(),false) then
    perform public.assert_staff_invite_owner(p_shop);
  end if;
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
revoke all on function public.create_staff_invitation(text,text,text,text,uuid,text) from public,anon,service_role;
grant execute on function public.create_staff_invitation(text,text,text,text,uuid,text) to authenticated;
