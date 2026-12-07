# Backups

The Supabase free plan keeps no automatic backups, so these are the copies that exist:

| What | Where | Produced by |
|---|---|---|
| Structure only | `supabase/schema.sql` in this repo | `node scripts/backup-db.mjs --schema-only` |
| Structure + every row | Google Drive folder `juice-menu-backups`, account `abncodee13@gmail.com` | `node scripts/backup-db.mjs` then an upload |
| (optional) same file in a private git repo | needs a token that can create a repo; not set up | — |

The Drive folder holds `juice-menu-YYYY-MM-DD.sql.gz`, one per day, and keeps the last 14.
A dump carries customer names, phone numbers and the `auth.users` login records, so the
folder is never shared and nothing from it is ever committed here.

## Daily run

The script needs no database password: it reads through the Supabase management API
(token from `SUPABASE_ACCESS_TOKEN`, or the vault path at the top of the script) and never
writes to production.

```bash
# a fresh clone is enough; the token is only needed to clone the repo
git clone https://x-access-token:$GITHUB_TOKEN@github.com/Abanoub13-7/juice-menu.git
cd juice-menu
node scripts/backup-db.mjs --out /home/sandbox/juice-menu-backups
```

If it exits non-zero, the backup did not happen: report the failure, never the day as
covered. Then upload `juice-menu-YYYY-MM-DD.sql.gz` to the Drive folder
`1sqcLHUNlkkmmA-jOKz2kfVyiduJbKZ9r` and delete any file there older than 14 days.

## Checking a dump

```bash
node scripts/backup-db.mjs --verify /path/to/juice-menu-YYYY-MM-DD.sql.gz
```

It creates a throwaway schema, replays every row into it, compares a full-row hash per
table against the live table, replays the login rows into a clone of `auth.users`, prints
`MATCH` and drops both. It prints `MISMATCH` and exits non-zero if anything differs.
Last run, 2026-12-07: 22 tables, 1,426 rows, 48 of 48 logins, all identical.

## Restoring

The file is plain SQL in one transaction: the structure first, then `insert ... select *
from jsonb_populate_record(...)` per row, then the `auth.users` rows.

- Into a new, empty Supabase project: run `supabase/schema.sql` first (it creates the
  `public` objects), then the data half of the dump. The `auth.users` inserts assume the
  project's own `auth.users`; they are written column by column so a slightly different
  auth schema still loads, and the accounts keep their password hashes.
- Into the same project after damage: restore only the tables you lost, from the same
  file, table by table. Every insert is `on conflict do nothing`, so re-running is safe.
- Not covered: files in Supabase Storage, and anything outside the `public` and
  `auth.users` schemas.

The dump is a record, not a migration path: use `supabase/migrations/` to change the
schema, and `supabase/schema.sql` to rebuild an empty database.
