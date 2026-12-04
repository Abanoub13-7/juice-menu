# Leak test: can one shop touch another?

`tests/leak_test.sql` runs 78 checks with four simulated logins:
A owner of alharam, B owner of testshop, C barista of testshop, D belongs to no shop,
plus anonymous visitors. It tries every staff function across shops in both directions,
direct table reads, and checks that real work still succeeds.
Last run: 78 pass / 0 fail with the batch 6 migration, 34 pass / 44 fail without it.

**Run it on a LOCAL database only, never on production.** It needs a copy of the schema and
data. The test itself runs inside one transaction and rolls back, but it needs the
`testshop` shop and three extra logins to exist.

## Steps (for a developer or Claude on a computer)
1. Local PostgreSQL with the repo's migrations applied, and the production data loaded.
2. Auth shim (local only). Supabase's `auth.uid()` reads the request token. A plain
   Postgres has no such function, so create it:
```sql
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'sub', '')::uuid $$;
```
   The test stops with a clear error if `auth.uid()` does not follow the token. That check
   exists because an earlier version of this shim ignored the token and made every user
   look like the same user, which would have made the test pass for the wrong reason.
3. Create the users and shop (A must already be the alharam owner):
```sql
insert into auth.users (id, email) values
 ('aaaaaaaa-0000-0000-0000-00000000000b','b@test.local'),
 ('aaaaaaaa-0000-0000-0000-00000000000c','c@test.local'),
 ('aaaaaaaa-0000-0000-0000-00000000000d','d@test.local');
```
   then run `scripts/create_shop.sql` with shop id `testshop`, copy from `alharam`, members
   `b@test.local` owner and `c@test.local` barista.
4. `psql "$LOCAL_URL" -f tests/leak_test.sql`. Read the last table: `failed` must be 0.
5. When done: `psql "$LOCAL_URL" -f tests/leak_cleanup.sql`.

## Not covered
Real Supabase Auth tokens, the real browser, PostgREST. The test calls the functions as
the `anon` and `authenticated` database roles with simulated token claims.
