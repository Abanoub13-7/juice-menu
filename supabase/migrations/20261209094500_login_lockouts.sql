-- A per-account lockout for password sign-in, so a person guessing one account's
-- password meets a wall instead of the provider's shared rate limit. The counter
-- lives here, and only the sign-in function touches it; no client role can read or
-- write this table, so nobody can clear their own lockout or read someone's.
create table if not exists public.login_lockouts (
  email text primary key,
  failures integer not null default 0,
  first_failure_at timestamptz not null default now(),
  last_failure_at timestamptz not null default now(),
  locked_until timestamptz
);

alter table public.login_lockouts enable row level security;
revoke all on public.login_lockouts from anon, authenticated;

-- One row per account, pruned by the sign-in function when a day passes without a
-- failure: an account that nobody is guessing at should not keep a counter at all.
create index if not exists login_lockouts_last_failure_idx on public.login_lockouts (last_failure_at desc);

-- The lockout schedule: the first four wrong passwords are free, then the wait
-- doubles from a minute to a quarter of an hour and stops there, so an account is
-- never locked permanently and its owner can always get back in.
create or replace function public.login_lockout_delay(p_failures integer)
returns integer
language sql
immutable
as $$
  select case
    when p_failures < 5 then 0
    when p_failures = 5 then 60
    when p_failures = 6 then 120
    when p_failures = 7 then 240
    when p_failures = 8 then 480
    else 900
  end;
$$;

revoke all on function public.login_lockout_delay(integer) from anon, authenticated;
