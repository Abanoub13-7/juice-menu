---
name: database-migrations
description: The migration rules in juice-menu, the known drift between the local files and supabase_migrations.schema_migrations, and what to do about it. Read before adding or applying any SQL.
---

# Migrations

## The naming rule is enforced
`supabase/migrations/<14-digit version>_<snake_case_name>.sql`, for example
`20261212234500_login_captcha_site_key.sql`. `npm run check:migrations` fails on anything else:
- the name must match `^(\d{14})_([a-z0-9_]+)\.sql$`
- two files may not share a version
- every entry in `supabase/migrations.registry.json` must exist on disk **with the same md5**; editing
  an applied migration file breaks the build
- `supabase/config.toml` may not contain a `[remotes]` block (it would push config and seed at a
  persistent branch)

Keep the version and name intact when handing the SQL to the approved Management API deployment workflow. The SQL query endpoint itself is not a migration ledger.

## Reconcile before applying or rebuilding
The remote history was last reported at `20261208121000`; later changes were applied manually. Re-check the history and actual schema before acting. The local registry pins known SQL files by checksum, but neither it nor the remote ledger proves the current schema. `supabase/MIGRATION_RECOVERY.md` and `baseline_remote.sql` describe a historical snapshot, not a fresh-install recipe.

For a new environment, take or obtain a current schema-only baseline from the intended project and record its source and cutoff. Restore into an isolated Supabase project with matching PostgreSQL and extensions; use only approved test seed data. Check functions, grants, RLS, storage policies and Realtime settings against the source. Apply only migrations verified missing from that baseline, in order. Run the tenant and auth smoke tests before relying on the result. Do not concatenate old snapshots or run `supabase db push` on production to repair the history. Reconcile ledger entries separately only after verifying their effects and getting approval.

## Adding a migration
1. Add one uniquely versioned file; never edit an applied SQL file. Run `npm run check:migrations`.
2. Apply and test it on a disposable baseline first. Note prerequisites and recovery steps in the patch handoff.
3. For an authorized release, verify the target project, hand off the exact SQL and version, and check live definitions and behavior afterward. Register the version/name/checksum only after verified application; do not mark unverified SQL applied.

## When something goes wrong
- **Never** rewrite or delete an applied migration to fix it. Add a new one that corrects it; the
  registry md5 is there precisely to stop history from being edited.
- Test the SQL on a scratch database first: the functions in this repo are long and a syntax error
  surfaces only when applied. `supabase/rollback*/` holds the rollback notes that exist; check before
  writing a destructive statement.
- A policy or function change is a security change: read the `security-rules` skill before it.
