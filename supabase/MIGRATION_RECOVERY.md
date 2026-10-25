# Migration Recovery Notes

Date: 2026-09-13
Project: `juice-menu`
Project ref: `bkzpmislllnjuxlgtbod`

## Purpose

`baseline_remote.sql` records the observed Remote schema state as a local
schema baseline. It is not a migration-history reconstruction, not a data
backup, and not a replacement for the existing SQL files.

The baseline contains schema/state definitions only. It contains no data rows
from `menu_catalog`, `orders`, or `order_items`.

## Remote migration history

Observed with `npx.cmd supabase migration list`:

- `20260912203741`
- `20260912204309`
- `20260912204408`
- `20260912204423`
- `20260912204428`
- `20260912204436`
- `20260912204458`
- `20260912204508`
- `20260912204517`
- `20260912230208`
- `20260912230640`
- `20260913170102`

## Local migration history

The local directory contains:

- `20260913_admin_price_management.sql`
- `20260913_live_catalog_management.sql`

`schema.sql` and `catalog.sql` are local SQL documents, not entries in the
Supabase migration history.

## What is proven

- Remote has `menu_catalog`, `orders`, and `order_items`.
- Remote `menu_catalog` has 537 rows and 180 products.
- Remote has the live catalog columns and all requested admin RPCs.
- Remote has RLS enabled on all three core tables.
- Remote has SELECT policies for authenticated users on orders and order items.
- Remote has no direct table SELECT for anon.
- Remote has admin RPCs protected by `assert_admin()` and
  `auth.jwt() -> app_metadata ->> 'role' = 'admin'`.
- Remote `advance_order_status` checks authentication but does not check a
  barista/admin role.
- Remote Realtime includes `public.orders`.

## What is not proven

- The SQL content of the twelve Remote-only migration versions.
- Whether the missing local files were deleted, were created in another
  session/branch, or were never committed to this repository.
- Whether either local `20260913_*.sql` file was ever applied by that exact
  migration version. Their exact version does not appear in Remote history.
- The historical source of the effective `revoke_anon_update_catalog_price`
  result. The effective Remote privilege is verified as anon EXECUTE = NO,
  but no local migration with that name exists.

## Why Remote is the temporary source of truth

The Remote schema is the deployed state used by the application. Its observed
objects match the live catalog behavior: active flags, sorting columns, admin
catalog RPCs, and active-item validation in `create_order`. Local migrations
are incomplete relative to Remote history, so they cannot safely be treated as
a complete rebuild sequence.

## Baseline meaning

`baseline_remote.sql` represents the observed schema/state, including tables,
constraints, indexes, RLS state, policies, functions, function security,
search_path settings, grants, triggers, and the observed Realtime membership.

It does not attempt to make Local migration history equal Remote history. It
also does not include current table data or catalog INSERT statements.
`catalog.sql` remains the separate local seed document.

Realtime membership is documented as an observed comment rather than emitted
as `ALTER PUBLICATION`, because this phase must not provide an accidental path
to change Remote configuration.

## Verification notes

Remote vs baseline object coverage:

| Object | Remote | Baseline | Match |
|---|---|---|---|
| `menu_catalog` | Present, 13 columns | Represented | YES |
| `orders` | Present, 7 columns | Represented | YES |
| `order_items` | Present, 8 columns | Represented | YES |
| Primary/unique/foreign/check constraints | Present | Represented | YES |
| Core indexes | Present | Represented | YES |
| RLS enabled state | Enabled on all three | Represented | YES |
| RLS policies | Orders/items SELECT policies | Represented | YES |
| Table grants | Verified effective grants | Represented | YES |
| Requested RPCs | Present | Represented | YES |
| Function security/search_path | Verified | Represented | YES |
| Triggers | Three observed | Represented | YES |
| Realtime membership | `supabase_realtime.public.orders` | Commented as observed | NOT REPRESENTED AS DDL |
| Current data rows | Present remotely | Intentionally absent | NOT REPRESENTED |
| Remote migration SQL history | Versions only available | Not reconstructed | NOT REPRESENTED |

## Deferred issue

`advance_order_status` is intentionally represented as currently deployed,
including its current authentication-only authorization behavior. It was not
fixed in this phase and must be handled, if approved, by a separate future
migration.

## Safety record

The following operations were not executed:

- `supabase db push`: NOT RUN
- `supabase migration up`: NOT RUN
- `supabase db reset`: NOT RUN
- `supabase migration repair`: NOT RUN
- `supabase migration repair --status applied`: NOT RUN
- `supabase migration repair --status reverted`: NOT RUN
- Remote `INSERT`: NOT RUN
- Remote `UPDATE`: NOT RUN
- Remote `DELETE`: NOT RUN
- Remote `ALTER`: NOT RUN
- Remote `CREATE`: NOT RUN
- Remote `DROP`: NOT RUN
- Remote `TRUNCATE`: NOT RUN
- RLS, policy, grant, function, auth, catalog, order, and order-item changes:
  NOT RUN

`supabase db dump` was not used as a source because it requires Docker or
Podman in this environment. Remote inspection used `migration list`,
`gen types --linked`, and SELECT-only `db query --linked` calls.

## Update 2026-10-25 — customer order tracking expiry

Target verified: project `juice-menu` (`bkzpmislllnjuxlgtbod`), confirmed by the owner.
(A second project, `juice-menu-faisel-st` / `flldegaonlybpenxdhkb`, exists in the
same org and was NOT modified.)

Read-only comparison found production already matched the local
`20260913`–`20260916` files in effect (notes column, `menu_categories`,
category/admin RPCs, grants, triggers, RLS, Realtime on `orders`), under
different remote version numbers (`20260914211218`, `20260914211233`,
`20260914211241`). The only gap was `get_order_by_token(uuid)`, which lacked the
24-hour server-side expiry.

Applied remotely as version `20261024221225` (`customer_order_tracking_expiry`),
SQL identical to `migrations/20261025_customer_order_tracking_expiry.sql`.
Same signature and grants (anon, authenticated). No data touched.
Rollback: `rollback_20261025_customer_order_tracking_expiry.sql`.
No restorable data backup could be created through the available tools; the
change is a single function replacement with a saved rollback definition.

Known, intentionally NOT changed (needs separate approval):
- `advance_order_status` checks authentication only, not a barista/admin role.
- `admin_delete_completed_orders` permanently deletes completed orders.
- Advisor warnings: mutable search_path on `set_updated_at` and
  `enforce_status_progression`; leaked-password protection disabled.

## Update 2026-10-25 (second pass) — Supabase Preview failure and realignment

### Root cause of "Supabase Preview — Failing"

Evidence (Supabase `workflow_run_logs`, project `bkzpmislllnjuxlgtbod`, every run on
`git_ref=main`, repeated at 21:11, 21:22, 21:46–21:51 UTC and earlier):

```
INFO  Cloning git repo... git_ref=main
INFO  Reading project config... project_ref=bkzpmislllnjuxlgtbod
INFO  Skipping configuration for protected branch...
INFO  Connecting to database...
ERROR Remote migration versions not found in local migrations directory.
```

`list_branches` shows the `main` branch with status `MIGRATIONS_FAILED` since
2026-10-15 — before the 24-hour-expiry migration, so that change did not cause it.

Why: the database history had 16 versions (`20260912203741` … ), but the repo had
only six files with different, date-only prefixes (`20260913_…`, two of them
sharing `20260913`). None of the 16 remote versions existed locally, so the
Supabase CLI step that the integration runs refuses to continue. Vercel is a
separate integration and is unaffected (its build passed).

A second, latent problem: even with correct names, the old local chain cannot be
replayed on an empty database (the first file revokes on `public.menu_catalog`,
which no local migration created) — this would have failed every preview branch.
Reproduced on an isolated PostgreSQL: `relation "public.menu_catalog" does not exist`.

### Fix (files only; production database untouched by this change)

`supabase/migrations/` now contains exactly the 16 versions in
`supabase_migrations.schema_migrations`, each file byte-identical (md5) to the
statements stored there (see `migrations.registry.json`). The 10 versions that
were missing locally (initial schema, catalog seed, 8 historical `e2e_test_*`,
`revoke_anon_update_catalog_price`) were reconstructed from the registry; the
catalog seed equals lines 1–540 of `catalog.sql`.
Replaying all 16 on an empty database succeeds and reproduces production:
21/21 function bodies and EXECUTE grants, 34 columns, 17 constraints, 10 indexes,
3 triggers, 2 policies, Realtime on `orders`. The replay leaves one test order,
created by the historical `e2e_test_create_order` migration; this only affects
fresh/preview databases.

`npm run check:migrations` fails if names/versions drift or an applied file changes.

### Local ↔ database mapping

| Version in DB | File in `migrations/` | Previously named locally | Difference before this pass |
|---|---|---|---|
| 20260912203741 city_drink_alharam_schema | same | — (missing) | missing locally |
| 20260912204309 city_drink_alharam_catalog | same | — (missing; = catalog.sql 1–540) | missing locally |
| 20260912204408 … 20260912204517 (7 × e2e_test_*) | same | — (missing) | missing locally |
| 20260912230208 admin_price_management | same | 20260913_admin_price_management | naming only |
| 20260912230640 revoke_anon_update_catalog_price | same | — (missing) | missing locally |
| 20260913170102 live_catalog_management | same | 20260913_live_catalog_management | naming only |
| 20260914211218 order_item_notes | same | 20260914_order_item_notes | naming only |
| 20260914211233 categories_and_admin_cleanup | same | 20260915_categories_and_admin_cleanup | **content** (DO UPDATE vs DO NOTHING) |
| 20260914211241 category_management | same | 20260916_category_management | naming only |
| 20261024221225 customer_order_tracking_expiry | same | 20261025_customer_order_tracking_expiry | naming + 2 comment lines |

No `migration repair`, `db push` or re-application was used; the database
registry was not modified. Originals are in `history/local-original-migrations/`.

### Corrections to earlier notes in this file

* The statement above that production "already matched the local 20260913–20260916
  files in effect" was too loose: four matched, `20260915_…` did not (see table).
* `schema.sql` is now a documented reference snapshot, not an installer.
* `baseline_remote.sql` is unchanged except for a header marking it historical.

### Not applied (needs separate approval)

`supabase/proposed/20261025_security_hardening.PROPOSED.sql` — role check in
`advance_order_status`, staff-only read policies, fixed `search_path`. It lives
outside `migrations/` on purpose so no integration applies it.

## Update 2026-10-25 (third pass) — pre-push review

* **Registry check against the live database** (not only `migrations.registry.json`):
  all 16 files in the delivered ZIP have the same md5 as
  `md5(array_to_string(statements, E'\n'))` read from
  `supabase_migrations.schema_migrations` of project `juice-menu`
  (`bkzpmislllnjuxlgtbod`), one statement per version, names equal to file names.
* **Historical e2e migrations on a fresh database.** Replaying the history on an
  empty database leaves exactly one order: `20260912204408_e2e_test_create_order`
  calls `create_order()` (random id) while `20260912204517_e2e_test_cleanup` deletes
  the fixed id `414317e7-aa53-4d72-8644-7674fab47568`, which never matches. The
  scratch table `_e2e_test_scratch` is dropped correctly. Both migrations are applied
  on production and are not modified. The leftover is removed by `supabase/seed.sql`
  (guarded: exactly one order, created in the last hour, with exactly the two e2e
  items). Seed files run on local `db reset` and on Preview branches, and are ignored
  by production unless a `[remotes]` block exists — `config.toml` has none and
  `npm run check:migrations` fails if one is added.
* **`config.toml`.** The Supabase docs do not require it: without it the configure
  step only enables Database Webhooks, and the migrations step does not read it. The
  failing step in the logs is the migrations check, which ran with no `config.toml`.
  A minimal one was added only to make the seed explicit (`[db.seed]`).
* **Check the integration's "Supabase directory" setting.** It must be the path from
  the repository root to the folder that contains `supabase/` (`.` if `supabase/`
  is at the repo root). A wrong path also yields "Remote migration versions not
  found in local migrations directory", because no local files are found.
