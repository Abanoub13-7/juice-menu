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
2. **The gate runs first, then the push.** Production deploys automatically from `main`:
   the Vercel git pipeline builds every push, and nothing in this repo can refuse one. So
   the order is the mechanism, and `npm run deploy` is the only supported way to reach
   production - it runs the gate and only pushes when the gate exits zero. A bare
   `git push origin main` skips the gate; do not do it.
   The gate deploys the candidate commit to staging itself, waits for that deployment, reads
   `/build-commit.txt` off the running site to prove it is serving that commit, and only
   then runs the suite against that URL. So it tests the build under review, not whatever
   production is serving.
3. **A deploy is live only when the served `index.html` names the new asset.** Fetch the
   site's own `/`, read `assets/index-*.js` out of it and quote that hash. A READY
   deployment, a green pipeline and a build log are not proof. A change that only touches
   `index.html` keeps the same asset hash, so for those read the served HTML itself: the
   hash cannot tell you whether the page changed.
4. **Nothing that changes a shop can be pressed while a screen is showing a saved copy.**
   The suite checks that the copy is labelled as a copy.
5. **The suite writes only inside the test shop, and cleans only its own rows.** Every row
   it creates has `shop_id = 'test-lab'` and the phone number it types into the guest form,
   plus the two logins `test-owner@juicemenu.test` and `test-barista@juicemenu.test`. Its
   cleanup deletes orders with that number and nothing else, so an order a person places in
   the test shop survives a run. It prints the shop's count and its own count each time.
   The cost, stated plainly: the suite can no longer assert that the shop is empty - only
   that it left nothing of its own behind. Never point it at a real shop's rows.
6. **Never force-push, and never resolve a conflict in a deploy by rewriting history.**
   If a push does not apply cleanly, stop and say so.

## The gate

```sh
. /home/sandbox/viteenv.sh          # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE
export VERCEL_BYPASS=...            # staging's protection-bypass secret, while staging is protected
BASE_URL=https://<staging-url> npm run gate      # the gate alone
BASE_URL=https://<staging-url> npm run deploy    # the gate, then the push to main
```

Every read and every delete in the suite fails the run when it does not come back 2xx: a
failed read is never a zero, so a cleanup cannot pass by proving nothing. The test shop's
delivery settings are captured before the run and restored to exactly those values in a
`finally` block, so a run that dies halfway still puts the shop back.

It needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `CI_OWNER_PASSWORD`,
`CI_BARISTA_PASSWORD` and `SUPABASE_SERVICE_ROLE` in the environment. The two CI logins
(`test-ci-owner@juicemenu.test`, `test-ci-barista@juicemenu.test`) are the accounts that read
the shop and write its settings back; the service role is used for one thing only, minting a
session for those logins, because Supabase's captcha refuses password sign-in from a headless
run. No shop data is read or written with it. `tests/suite.mjs` is the suite; `tests/suite.sh`
is the entry point and `npm run predeploy` runs it, so a `npm run deploy` cannot skip it.

The suite deletes nothing. Deleting an order needs `admin_delete_order`, which requires a
platform admin, and there is no shop-scoped delete; a CI login must not be a platform admin.
So the suite creates no order at all - the guest press stops at the below-minimum guard, which
is answered in words - and a row carrying the suite's phone number fails the run for a person
to look at instead of being removed. A shop-scoped cleanup function would bring automated
cleanup back; that is a schema change and is not in yet.

### In CI: two jobs, two amounts of trust

`.github/workflows/gate.yml` splits the work:

- `build` runs on every pull request, fork included, with **no secrets**: `npm ci`,
  `npm run lint`, `npm run build`. A candidate commit can run here as much as it likes.
- `gate` never runs on a pull request. It holds the Vercel token, the CI logins and the
  service role, sits behind the `staging-gate` environment, and checks out **`main`** into
  `harness/` - so the code that runs with those credentials is reviewed code, not the
  candidate's. It deploys the candidate commit to staging through the Vercel API, proves the
  served `/build-commit.txt` equals that commit, and runs the suite from the harness against
  it. The candidate's own code is only ever executed inside the deployed staging site, in a
  browser, against the test shop.

The `staging-gate` environment holds those secrets and has no reviewers: the boundary is the
harness coming from `main`, not a human pause before the job starts.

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
7. the shop is left with no order of its own, with the counts printed before and after.

## Staging

The staging project has no GitHub webhook, so a push to `staging` does not build it. The
gate deploys it itself, through the Vercel API, at the exact candidate commit; that costs
one API deployment per run (the free plan allows 100 a day). Each deployment gets its own
URL and the project is protected by Vercel SSO, which is why the suite sends the project's
protection-bypass secret in `x-vercel-protection-bypass`.

## Staging

Staging is protected by Vercel SSO. Requests need the project's protection-bypass secret in
`x-vercel-protection-bypass`, which is why the gate takes `VERCEL_BYPASS`. Staging uses the
same Supabase project as production, so a staging change can touch real rows: that is why
rule 5 exists.

## A page that never finishes loading

`public/boot.js` is unversioned and runs before the bundle. At four seconds without a
mounted app it puts a retry on top of the splash, and at eight it reloads onto the current
build once, then clears the worker and its caches and asks the server again. The worker
itself takes a new build on the next load (skipWaiting, clients.claim, one cache per build)
and answers a navigation network-first with a 2.5 second deadline before the saved shell.

## Rolling back

Every deploy keeps its own URL. To roll back, redeploy the last commit that was live and
confirm the served asset hash changed, exactly as in rule 3.
