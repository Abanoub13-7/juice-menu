-- 20261212230000_platform_admin_requires_aal2.sql
--
-- Two-step verification is enforced by the database, not only by the login page.
--
-- Until now the page asked for the code, but every platform-admin function accepted any
-- session: a password alone opens an aal1 session, and calling the RPC directly with that
-- session reached the platform console, its shops, its money and its deletions. The page
-- was a suggestion; this is the lock.
--
-- The guard refuses a session whose assurance level is not aal2. Supabase puts the level
-- in the token as the `aal` claim, so `auth.jwt() ->> 'aal'` is 'aal1' after a password and
-- 'aal2' only after the authenticator code has been verified. Nothing else about the guard
-- changes: it still requires a signed-in user who is in public.platform_admins.
--
-- The error is raised with its own wording so the console can tell this apart from "not
-- allowed" and send the owner to the page where he enrols, instead of showing him a
-- generic failure. A missing claim counts as aal1: a token that does not say it passed the
-- second step has not passed it.
--
-- Every platform-admin function in this schema calls this guard, including the ones that
-- confirm payments and change plans, so they are all covered by this one change. The
-- boolean `am_i_platform_admin()` is deliberately left alone: the console calls it to find
-- out who the caller is before it can tell them anything, and it moves no money.

create or replace function public.assert_platform_admin()
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_aal text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then
    raise exception 'Not allowed';
  end if;
  v_aal := nullif(auth.jwt() ->> 'aal', '');
  if v_aal is distinct from 'aal2' then
    raise exception 'two_step_required'
      using errcode = '42501',
            hint = 'Verify the second step for this session, then call again';
  end if;
end;
$function$;

revoke all on function public.assert_platform_admin() from public, anon;
grant execute on function public.assert_platform_admin() to authenticated, service_role;
