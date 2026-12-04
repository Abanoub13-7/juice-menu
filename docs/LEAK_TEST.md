# Leak test: can one shop touch another?

`tests/leak_test.sql` runs 135 checks with four simulated logins:
A owner of alharam, B owner of testshop, C barista of testshop, D belongs to no shop,
E a platform admin, F a login that never confirmed its email, plus anonymous visitors.
It tries every staff function across shops in both directions, the shop and staff
functions (who may create a shop, who may add staff), direct table reads, and checks that
real work still succeeds.
Last run: 135 pass / 0 fail with batches 5 and 6 applied, 106 pass / 0 fail with batch 6
alone, and 34 pass / 44 fail with neither (that run is the evidence of the hole).

**Run it on a LOCAL database only, never on production.** It needs a copy of the schema and
data. The test itself runs inside one transaction and rolls back, but it needs the
`testshop` shop and the extra logins to exist.

## Steps (for a developer or Claude on a computer)
1. Local PostgreSQL with the repo's migrations applied, and the production data loaded.
2. Auth shim (local only). Supabase's `auth.uid()` reads the request token. A plain
   Postgres has no such function, so create it:
```sql
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'sub', '')::uuid $$;
```
   The test stops with a clear error if `auth.uid()` does not follow the token. That check
   exists because an earlier version of this shim ignored the token and made every user
   look like the same user, which would have made the test pass for the wrong reason.
3. Create the users and the second shop (A must already be the alharam owner):
```sql
insert into auth.users (id, email, email_confirmed_at) values
 ('aaaaaaaa-0000-0000-0000-00000000000b','owner-b@test.local', now()),
 ('aaaaaaaa-0000-0000-0000-00000000000c','barista-b@test.local', now()),
 ('aaaaaaaa-0000-0000-0000-00000000000d','nobody@test.local', now());
```
   then run `scripts/create_shop.sql` with shop id `testshop`, copy from `alharam`, members
   `owner-b@test.local` owner and `barista-b@test.local` barista.
   The test creates E and F itself, and sets the platform admin for its own run.
4. `psql "$LOCAL_URL" -f tests/leak_test.sql`. Read the last table: `failed` must be 0.
5. When done: `psql "$LOCAL_URL" -f tests/leak_cleanup.sql`.

## The create-shop function
`tests/function/run.sh` compiles `supabase/functions/create-shop/handler.ts` with `tsc` and
runs 12 checks against fake clients: no token, bad token, a shop owner who is not the
platform admin, bad input, an email that already has a login, a failed shop (the account it
made is deleted again), the happy path, and that the password never appears in an error.
It does not talk to Supabase, so it proves the logic and not the deployment.

## Not covered
Real Supabase Auth tokens, the real browser, PostgREST, and the Edge Function running on
Supabase. The leak test calls the functions as the `anon` and `authenticated` database roles
with simulated token claims.
