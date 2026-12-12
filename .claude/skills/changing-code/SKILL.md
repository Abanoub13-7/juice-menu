---
name: changing-code
description: How a change reaches production in juice-menu - branches, patch files, the Vercel build, edge functions that deploy separately, and the checks that must pass first. Read before making any change here.
---

# Changing code here

## The path a change takes
1. Work on a branch off `main`. Never commit straight to `main`.
2. One change per patch. Run `git format-patch -1 --stdout > NN-what-it-does.patch`. Include the base revision, tests, deployment order and anything unverified.
3. Hand the patch to the maintainer for application and push. Do not push or deploy independently.
4. Vercel builds `main`: `npm run build` bundles the PDF renderer, runs `tsc -b`, then runs `vite build`. Client routes are in `src/App.tsx`; Vercel functions under `api/` are separate.

## What the repo push does NOT deploy
- **Edge functions.** `supabase/functions/*` is not part of the Vercel build. Each one needs
  `supabase functions deploy <name>` of its own, and it must be declared in `supabase/config.toml`
  under `[functions.<name>]` with `enabled = true`; verify the named function and its existing `verify_jwt` setting explicitly.
- **Database migrations.** SQL in `supabase/migrations/` is a record, not a deploy step. It is applied
  by hand through the Management API. See the `database-migrations` skill.
- **Edge function environment.** `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` and any API keys
  are set in the Supabase project, not in the repo. Do not touch them to make something work.

## Checks before a patch is called done
```
npm run lint              # tsc --noEmit
npm run build             # bundle renderer + tsc -b + vite build
npm run check:migrations  # only if supabase/migrations changed
```
`npm run build` failing is not a style problem: `scripts/bundle-renderer.mjs` regenerates
`api/_menu-renderer.mjs`, and that file is committed, so a build failure leaves the repo inconsistent.

## After an authorized release
Check the Vercel deployment revision and affected routes. For changed Edge Functions, verify the separate Supabase deployment and smoke-test the expected behavior. A green Git push proves neither the function nor a migration landed. If a change spans SQL, functions and the app, confirm the rollout order before releasing.

## Never
- Never edit `api/_menu-renderer.mjs` by hand; edit `src/lib/menuPdfServer.ts` and run the build.
- Never commit `tsconfig.tsbuildinfo` or `supabase/.temp/cli-latest`; they are build/cache files.
- Never run `supabase/schema.sql`, `supabase/catalog.sql` or `supabase/seed.sql` against production.
