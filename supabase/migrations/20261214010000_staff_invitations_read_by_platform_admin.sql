-- A platform admin answers a shop owner's problem by reading, so the invitation log is
-- readable by a platform admin the same way staff_list already is. The same two-step gate
-- applies (platform_admin_verified, not am_i_platform_admin), so this read is no looser than
-- the team list beside it. Writes are untouched: creating, deciding and deleting an
-- invitation stay with the shop's own owner.
create or replace function public.list_staff_invitations(p_shop text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not coalesce(public.platform_admin_verified(),false) then
    perform public.assert_staff_invite_owner(p_shop);
  end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select id,name,phone,email,role,created_at,expires_at,claimed_email,
      case when approved_at is not null then 'activated' when revoked_at is not null then 'revoked'
           when expires_at<=now() then 'expired' when claimed_at is not null then 'waiting' else 'invited' end as status
    from staff_private.invitations where shop_id=p_shop order by created_at desc limit 100
  ) x),'[]'::jsonb);
end;
$$;
