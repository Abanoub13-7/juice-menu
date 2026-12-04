-- 20261204233000_platform_revoke_sessions.sql
--
-- Backs the dashboard's «كلمة مرور جديدة» button. Setting a new password does not end the
-- sessions that already hold a refresh token, so "the old password no longer works" would
-- otherwise be a half truth: every signed-in device would stay signed in.
--
-- Supabase's admin API can only sign out with the user's own token, so the sessions are
-- ended where they live: auth.refresh_tokens. Deleting a user's rows there means the next
-- refresh fails and the device has to sign in again. Existing access tokens still live out
-- their hour, which is the same behaviour as any password change.
--
-- auth.refresh_tokens.user_id is character varying(255), not uuid, hence the cast.
-- Execute is granted to service_role only: no signed-in browser can call this. The Edge
-- Function checks platform_admins before it calls it with the service key.
--
-- Safe to apply on its own: one new function, no table change, no data change.
-- Idempotent.

create or replace function public.platform_revoke_sessions(p_user_id uuid)
returns void
language sql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
  delete from auth.refresh_tokens where user_id = p_user_id::text;
$function$;

revoke all on function public.platform_revoke_sessions(uuid) from public, anon, authenticated;
grant execute on function public.platform_revoke_sessions(uuid) to service_role;
