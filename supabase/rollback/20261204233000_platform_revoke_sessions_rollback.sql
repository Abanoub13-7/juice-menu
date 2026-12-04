-- Rollback for 20261204233000_platform_revoke_sessions.sql
-- Removes the helper the reset-password function calls. Rolling back leaves password
-- resets working but no longer ends the old sessions, so roll back only if the function
-- itself is being removed.

drop function if exists public.platform_revoke_sessions(uuid);
