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
