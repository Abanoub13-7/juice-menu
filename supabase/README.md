# Local migration files before the 2026-10-25 realignment

`local-original-migrations/` holds the six files exactly as they were in the repo
before they were renamed to the versions recorded in the database. They are kept
only for history and are **not** read by Supabase (outside `supabase/migrations/`).

| Original file | Now | Difference |
|---|---|---|
| `20260913_admin_price_management.sql` | `migrations/20260912230208_admin_price_management.sql` | none (byte-identical) |
| `20260913_live_catalog_management.sql` | `migrations/20260913170102_live_catalog_management.sql` | none (byte-identical) |
| `20260914_order_item_notes.sql` | `migrations/20260914211218_order_item_notes.sql` | leading newline only |
| `20260915_categories_and_admin_cleanup.sql` | `migrations/20260914211233_categories_and_admin_cleanup.sql` | **real**: the original seeded categories with `ON CONFLICT DO UPDATE` (would overwrite admin-edited names/order if re-run); what was applied uses `ON CONFLICT DO NOTHING` plus a 3-line comment. The migrations folder keeps the applied version. |
| `20260916_category_management.sql` | `migrations/20260914211241_category_management.sql` | leading newline only |
| `20261025_customer_order_tracking_expiry.sql` | `migrations/20261024221225_customer_order_tracking_expiry.sql` | the original had 2 leading comment lines ("Customer order links are valid for 24 hours from order creation. / No new table/column is required; order creation time is authoritative."); the applied SQL has none |

Version `20261024221225` is the UTC time the migration was applied (22:12:25 UTC on
24 Oct = 01:12 on 25 Oct in Cairo), which is why the original file name said 20261025.

`20260913_live_catalog_management.generated.sql` is where
`scripts/generate-live-catalog-migration.mjs` now writes its output, so running the
generator can no longer create a duplicate migration version.

## Backups (the free plan keeps none)

Production keeps no automatic backup, so the data exists in exactly two copies outside
Supabase:

| What | Where | Produced by |
|---|---|---|
| Structure only | `supabase/schema.sql`, in this repo | `node scripts/backup-db.mjs --schema-only` |
| Structure + every row | a **private** repo, never this one | `node scripts/backup-db.mjs --out <dir> --push --retention 14` |

`schema.sql` is a live snapshot of production, last taken 2026-12-07: 22 tables, 126
functions, 9 triggers, 7 policies, 45 indexes, 79 constraints. It is a reference and a
rebuild aid, not a migration: applying it to an existing database will not work, use
`supabase/migrations/` for changes. The 2026-10-25 replay snapshot it replaced is kept at
`supabase/history/schema-2026-10-25.sql`.

`scripts/backup-db.mjs` reads production through the management API and never writes to it.
The one exception is `--verify`, which creates a throwaway schema, replays every row into
it, compares a full-row hash per table against the live table, prints `MATCH` and drops the
schema. It needs no database password. On 2026-12-07 the first dump matched on all 22
tables, 1426 rows.

A dump carries customer names and phone numbers and the `auth.users` password hashes, so it
must never be committed to this repo. `scripts/backup.sh` (pg_dump) still works if a
`SUPABASE_DB_URL` is ever set, but it needs the database password; the script above does not.

Day-to-day steps, the restore procedure and what a dump does not cover: `supabase/BACKUP.md`.
