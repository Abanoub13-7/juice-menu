# Testing Supabase Preview with a Pull Request

1. In Supabase → Project Settings → Integrations → GitHub, check **Supabase directory**:
   `.` if `supabase/` is at the repository root, otherwise the folder that contains it.
   Do not change production-deploy options for this test.
2. Locally: `npm ci && npm run check:migrations && npm run lint && npm run build`.
3. Push a new branch and open a Pull Request to `main`.
4. In the PR, open the **Supabase Preview** check → Details. The steps should read
   clone, pull, health, configure, migrate, seed, deploy with no `ERROR`.
5. In Supabase → Branches: the preview branch must reach `FUNCTIONS_DEPLOYED`/healthy
   and the `main` branch must stop showing `MIGRATIONS_FAILED` after the next run on `main`.
6. Logs: Supabase → Logs → source `workflow_run_logs` (or the Branches deployment
   logs). The line `Remote migration versions not found in local migrations directory`
   must no longer appear for new runs.
7. In the preview database (never production): 16 rows in `supabase_migrations.schema_migrations`,
   537 rows in `menu_catalog`, 11 in `menu_categories`, 0 rows in `orders`.
8. If it still fails, copy the full ERROR line(s) from the step that failed and send them.
