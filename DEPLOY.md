# Deploying

Two environments, one database.

| | branch | project | what it is for |
| --- | --- | --- | --- |
| staging | `staging` | `juice-menu-staging` | where the gate runs and where a change is seen first (each deploy gets its own URL) |
| production | `main` | `juice-menu` | the shops |

## The rules

1. **Staging deploys from the `staging` branch, production from `main`.** The staging
   project is linked to this repository, so a push to `staging` builds it as that project's
   deployment (its own URL, protected by SSO); nothing else deploys either environment.
2. **No production deploy until the gate passes on staging.** The gate is
   `npm run gate` (same thing as `npm run predeploy`), and it runs the suite against
   staging. A non-zero exit stops the deploy; do not work around it.
3. **A deploy is live only when the served `index.html` names the new asset.** Fetch the
   site's own `/`, read `assets/index-*.js` out of it and quote that hash. A READY
   deployment, a green pipeline and a build log are not proof. A change that only touches
   `index.html` keeps the same asset hash, so for those read the served HTML itself: the
   hash cannot tell you whether the page changed.
4. **Nothing that changes a shop can be pressed while a screen is showing a saved copy.**
   The suite checks that the copy is labelled as a copy.
5. **The suite writes only inside the test shop.** Every row it creates has
   `shop_id = 'test-lab'`, plus the two logins `test-owner@juicemenu.test` and
   `test-barista@juicemenu.test`. It cleans that shop before it starts and after it ends
   and prints the counts each time. Never point it at a real shop's rows.
6. **Never force-push, and never resolve a conflict in a deploy by rewriting history.**
   If a push does not apply cleanly, stop and say so.

## The gate

```sh
. /home/sandbox/viteenv.sh          # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE
export VERCEL_BYPASS=...            # staging's protection-bypass secret, while staging is protected
BASE_URL=https://<staging-url> npm run gate
```

It needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE` in the
environment; the service role is used only to mint a session for the two test logins and to
clean the test shop's rows. `tests/suite.mjs` is the suite; `tests/suite.sh` is the entry
point and `npm run predeploy` runs it, so a `npm run deploy` cannot skip it.

What it asserts, in this order:

1. the two test logins get a session, and the test shop starts with no orders and no items;
2. the admin RPC answers for the account's own shop and refuses another shop for the same
   session, and another shop's orders read returns no rows;
3. a guest sees the menu, puts an item in the cart, gets an order form with delivery and
   pickup, sees the address field and the security check, and the send button stays shut
   until the check answers;
4. the owner console opens on its own shop and the barista board opens for the barista;
5. another shop's console is refused, with no shop name on the screen;
6. with no network, a member's console says it is showing the saved copy instead of a
   spinner or a permission answer;
7. the shop is left clean, with the counts printed.

## Staging

Staging is protected by Vercel SSO. Requests need the project's protection-bypass secret in
`x-vercel-protection-bypass`, which is why the gate takes `VERCEL_BYPASS`. Staging uses the
same Supabase project as production, so a staging change can touch real rows: that is why
rule 5 exists.

## Rolling back

Every deploy keeps its own URL. To roll back, redeploy the last commit that was live and
confirm the served asset hash changed, exactly as in rule 3.
