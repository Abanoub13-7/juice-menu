-- 20261212234500_login_captcha_site_key.sql
--
-- The console's login page needs the Turnstile site key to draw the check at all.
--
-- The guest order form gets it with the shop's public delivery settings, but /login
-- belongs to no shop, so it had no way to ask. This adds the smallest possible answer: the
-- site key, and only when both halves are configured, exactly like captcha_enabled(). A
-- Turnstile site key is public by design - it is printed in the page of every site that
-- uses one - and the secret never leaves the table it already lives in.
--
-- The enforcement itself is not here and cannot be: the counter that a script skips is the
-- auth service's own /auth/v1/token, and only the project's Auth CAPTCHA setting covers it.
-- What this does is let the page carry a token to that service through our sign-in
-- function, so the console keeps working the moment that setting is switched on.

create or replace function public.login_captcha_site_key()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.captcha_enabled()
      then coalesce((select btrim(c.turnstile_site_key) from public.captcha_config c where c.id), '')
    else ''
  end;
$$;

revoke all on function public.login_captcha_site_key() from public;
grant execute on function public.login_captcha_site_key() to anon, authenticated;
