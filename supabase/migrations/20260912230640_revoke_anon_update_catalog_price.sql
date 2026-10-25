-- Hardening: remove anon's implicit EXECUTE grant on update_catalog_price,
-- picked up from project-level default privileges when the function was
-- created. The function's own auth checks already block anon at runtime,
-- but the privilege itself should not exist for a client-write RPC.
revoke execute on function public.update_catalog_price(text, text, numeric) from anon;
