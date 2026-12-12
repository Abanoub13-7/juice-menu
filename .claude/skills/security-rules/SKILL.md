---
name: security-rules
description: The security posture juice-menu now lives by - aal2 for the platform admin, captcha on every password sign-in, RLS as the only real boundary, and the rule against widening a policy. Read before touching auth, policies, or anything that signs a user in.
---

# Security rules

## The anon key is public
The repo is public and `VITE_SUPABASE_ANON_KEY` ships in the browser bundle. **Row level security is
the boundary, not the client.** Any check that only exists in a page is decoration:
- Enable RLS on every new exposed table, with no policy until a policy is
  designed on purpose.
- Shop-scoped access goes through the `assert_shop_member*` helpers, never a hand-written
  `shop_id = ...` that forgets the platform admin branch or the driver case.
- Keep service-role and Management API credentials server-side and separate. A service-role key never
  appears in `src/`, never in a Vite variable, never in a test.

## Platform admin requires two steps
- `assert_platform_admin()` refuses a session whose assurance level is not `aal2` (the JWT carries
  `aal`; it is `aal2` only after the authenticator code is verified).
- Policies that used to call `am_i_platform_admin()` use `platform_admin_verified()` instead, which
  demands `aal2`. `am_i_platform_admin()` is left alone on purpose: it answers "is this the admin",
  not "may this session act".
- A new admin-only RPC or policy must use the aal2-guarded check. Adding a plain admin check beside a
  guarded one reopens the hole the guard closed.
- The console must tell an admin without a factor that two-step is required and link to
  `/account/security`. An enforcement that leaves a dead panel with no instruction is not done.

## Captcha on every password sign-in
Enforcement lives in the Supabase project (Authentication → Attack Protection → CAPTCHA, Cloudflare
Turnstile), which covers `/auth/v1/token` itself. The client half must exist everywhere a password is
used, or enforcement locks people out:
1. `/login` (`src/pages/LoginPage.tsx`) → `signInBarista(email, password, token)`
2. `/s/:slug/barista/login` (`src/pages/BaristaLoginPage.tsx`) → same call
3. the password-change page (`src/pages/ChangePasswordPage.tsx`) → `confirmCurrentPassword(current, token)`,
   which re-signs in to prove the current password
The site key comes from the `login_captcha_site_key()` RPC and the widget is
`src/components/TurnstileWidget.tsx`. A refused check is its own answer in Arabic, never "wrong
password", and never counted toward the five-attempt lockout. If the widget cannot load, the form must
still be usable: the server decides, the button never sits spinning.

## Rules that outrank convenience
- **Never widen a policy, grant or guard to make a test pass.** If a test needs more access, the test
  is wrong or the access is a real change to be argued for.
- Never add a bypass keyed on a header, a hostname, an email domain or a debug flag.
- Never ship an allowlist that exists only in the client.
- A function that returns an internal error must answer generically and log the detail; raw SQL text,
  table names and constraint names are not the caller's to read.
- Security headers live in `vercel.json`: CSP with `frame-ancestors 'none'`, `X-Frame-Options: DENY`
  on every route including the catch-all, HSTS, `X-Content-Type-Options`, `Referrer-Policy`. A new
  page is covered by the catch-all; do not add a route block that drops a header.

## Before calling a security change done
- Use disposable accounts and fixtures. Check platform actions refuse before MFA and work after MFA; check shop users remain scoped to their own shop, including Storage. Exercise all three password forms with enforcement enabled in staging, including rejected challenges and normal sign-in. Confirm the live project setting separately before claiming rollout is complete.
- Say what was not tested. Do not weaken policies or change production settings to get a passing test.
