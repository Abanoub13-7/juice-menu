-- ---------------------------------------------------------------------------
-- Fix: the private proof bucket could not be written or read.
--
-- The first policies asked storage.objects to look inside public.shop_members,
-- and that table has row level security on with no policy, so the lookup always
-- came back empty and every upload was refused. Membership and admin checks now
-- go through security-definer helpers, which is also how the rest of the app
-- already answers "is this person allowed here".
-- ---------------------------------------------------------------------------

create or replace function public.is_shop_member(p_shop_id text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
  select exists (
    select 1 from public.shop_members m
     where m.user_id = auth.uid()
       and m.shop_id = p_shop_id
  );
$function$;

revoke all on function public.is_shop_member(text) from public, anon;
grant execute on function public.is_shop_member(text) to authenticated, service_role;

-- the shop's own people add a proof, into their own folder
drop policy if exists subscription_proofs_member_insert on storage.objects;
create policy subscription_proofs_member_insert on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'subscription-proofs'
    and public.is_shop_member(split_part(name, '/', 1))
  );

-- they, and the platform admin, read one
drop policy if exists subscription_proofs_read on storage.objects;
create policy subscription_proofs_read on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'subscription-proofs'
    and (
      public.is_shop_member(split_part(name, '/', 1))
      or public.am_i_platform_admin()
    )
  );
