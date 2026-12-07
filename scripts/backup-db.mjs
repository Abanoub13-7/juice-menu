#!/usr/bin/env node
// Database backup for juice-menu.
//
// The Supabase free tier keeps no automatic backups, so this script is the only copy of
// the shop's data outside the database itself. It reads production and never writes to it:
// the only statement it runs that changes anything is the throwaway schema it creates and
// drops when you ask it to verify.
//
// What it produces
//   supabase/schema.sql                  structure only, committed to the app repo
//   <out>/juice-menu-YYYY-MM-DD.sql.gz   structure + every row, for the private backup repo
//
// Usage
//   node scripts/backup-db.mjs --schema-only
//       refresh supabase/schema.sql in the app repo. No data leaves the database.
//
//   node scripts/backup-db.mjs --out /path/to/backups [--retention 14] [--push]
//       write today's full dump; --push commits it to the private backup repo and deletes
//       dumps older than the retention window, then pushes that too.
//
//   node scripts/backup-db.mjs --verify <file.sql.gz>
//       replay every row into a throwaway schema, compare full-row hashes against the live
//       tables, drop the schema. Prints MATCH or the tables that differ.
//
// Exit code 0 means everything asked for happened. Anything else is a failure and the
// caller must report it: a backup that silently skips a day is worse than no backup,
// because you would believe you are covered.
//
// Environment
//   SUPABASE_ACCESS_TOKEN   management API token. Falls back to the vault path below.
//   BACKUP_DIR              default --out directory.
//   GITHUB_TOKEN            needed for --push.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const VAULT = '/home/sandbox/.vault/supabase-access-token-c30c6f/password';
const REF = process.env.SUPABASE_PROJECT_REF || 'bkzpmislllnjuxlgtbod';
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || (fs.existsSync(VAULT) ? fs.readFileSync(VAULT, 'utf8').trim() : '');
if (!TOKEN) fail('no Supabase access token: set SUPABASE_ACCESS_TOKEN or place one at ' + VAULT);

const argv = process.argv.slice(2);
const flag = (name) => argv.includes('--' + name);
const opt = (name, fallback) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};

function fail(message) {
  console.error('BACKUP FAILED: ' + message);
  process.exit(1);
}

async function q(text) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: text }),
  });
  const raw = await response.text();
  let rows;
  try { rows = JSON.parse(raw); } catch { fail('database answered with something that is not JSON: ' + raw.slice(0, 200)); }
  // the management API reports SQL errors in a message field, not only in error
  if (rows && (rows.error || rows.message)) fail('database error: ' + String(rows.error || rows.message).slice(0, 400));
  if (!Array.isArray(rows)) fail('unexpected answer: ' + JSON.stringify(rows).slice(0, 200));
  return rows;
}

// ---------------------------------------------------------------- structure

async function structure() {
  const out = [];
  const push = (line) => out.push(line);

  push('-- juice-menu database structure');
  push(`-- taken ${new Date().toISOString()} from the production project`);
  push('-- restore: psql "$DATABASE_URL" -f schema.sql');
  push('');

  const extensions = await q(`select extname, nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where extname <> 'plpgsql' order by extname`);
  if (extensions.length) {
    push('-- extensions');
    for (const row of extensions) push(`create extension if not exists "${row.extname}" with schema ${row.nspname};`);
    push('');
  }

  const enums = await q(`select t.typname, string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) labels
    from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' group by t.typname order by t.typname`);
  if (enums.length) {
    push('-- enums');
    for (const row of enums) push(`create type public."${row.typname}" as enum (${row.labels});`);
    push('');
  }

  const sequences = await q(`select sequencename, start_value, increment_by, min_value, max_value, cycle, coalesce(last_value, start_value) as last_value
    from pg_sequences where schemaname = 'public' order by sequencename`);
  if (sequences.length) {
    push('-- sequences');
    for (const s of sequences) {
      push(`create sequence if not exists public."${s.sequencename}" as bigint increment by ${s.increment_by} minvalue ${s.min_value} maxvalue ${s.max_value} start with ${s.start_value}${s.cycle ? ' cycle' : ''};`);
      push(`select setval('public."${s.sequencename}"', ${s.last_value}, true);`);
    }
    push('');
  }

  const tables = await q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' order by c.relname`);
  const columns = await q(`select table_name, column_name, data_type, udt_name, is_nullable, column_default,
      character_maximum_length, numeric_precision, numeric_scale, ordinal_position
    from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`);

  push('-- tables');
  for (const table of tables) {
    const cols = columns.filter((c) => c.table_name === table.relname);
    push(`create table if not exists public."${table.relname}" (`);
    const lines = cols.map((c) => {
      let type = c.data_type === 'USER-DEFINED' ? `public."${c.udt_name}"` : c.data_type;
      if (c.data_type === 'ARRAY') type = `${c.udt_name.replace(/^_/, '')}[]`;
      if (c.character_maximum_length) type = type.replace(/^character varying$/, `varchar(${c.character_maximum_length})`);
      if (c.data_type === 'numeric' && c.numeric_precision) type = `numeric(${c.numeric_precision},${c.numeric_scale ?? 0})`;
      if (c.data_type === 'timestamp with time zone') type = 'timestamptz';
      if (c.data_type === 'timestamp without time zone') type = 'timestamp';
      if (c.data_type === 'character varying') type = 'text';
      const def = c.column_default ? ` default ${c.column_default}` : '';
      return `  "${c.column_name}" ${type}${def}${c.is_nullable === 'NO' ? ' not null' : ''}`;
    });
    push(lines.join(',\n'));
    push(');');
  }
  push('');

  const constraints = await q(`select conrelid::regclass::text as table_name, conname, contype, pg_get_constraintdef(oid) as def
    from pg_constraint where connamespace = 'public'::regnamespace and contype in ('p','u','f','c')
    order by case contype when 'p' then 1 when 'u' then 2 when 'f' then 3 else 4 end, conname`);
  if (constraints.length) {
    push('-- keys and checks');
    for (const c of constraints) {
      const name = c.table_name.replace(/^public\./, '').replace(/"/g, '');
      push(`alter table public."${name}" add constraint "${c.conname}" ${c.def};`);
    }
    push('');
  }

  const indexes = await q(`select indexname, indexdef from pg_indexes
    where schemaname = 'public' and indexname not in (select conname from pg_constraint where connamespace = 'public'::regnamespace)
    order by indexname`);
  if (indexes.length) {
    push('-- indexes');
    for (const i of indexes) push(`${i.indexdef};`);
    push('');
  }

  const functions = await q(`select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
    order by p.proname, pg_get_function_identity_arguments(p.oid)`);
  push('-- functions');
  for (const f of functions) {
    push(f.def.trimEnd().replace(/;?$/, ';'));
    push('');
  }

  const triggers = await q(`select tgname, pg_get_triggerdef(t.oid) as def from pg_trigger t
    join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal order by tgname`);
  if (triggers.length) {
    push('-- triggers');
    for (const t of triggers) push(`${t.def};`);
    push('');
  }

  const rls = await q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity`);
  if (rls.length) {
    push('-- row level security');
    for (const r of rls) push(`alter table public."${r.relname}" enable row level security;`);
    const policies = await q(`select tablename, policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' order by tablename, policyname`);
    for (const p of policies) {
      let roles = p.roles;
      if (typeof roles === 'string') roles = roles.replace(/^\{/, '').replace(/\}$/, '').split(',').map((x) => x.replace(/^"|"$/g, '').trim()).filter(Boolean);
      roles = Array.isArray(roles) ? roles.join(', ') : roles;
      const parts = [`create policy "${p.policyname}" on public."${p.tablename}"`];
      if (p.cmd && p.cmd !== 'ALL') parts.push(`for ${p.cmd.toLowerCase()}`);
      if (roles) parts.push(`to ${roles}`);
      if (p.qual) parts.push(`using (${p.qual})`);
      if (p.with_check) parts.push(`with check (${p.with_check})`);
      push(parts.join(' ') + ';');
    }
    push('');
  }

  const grants = await q(`select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) privs
    from information_schema.role_table_grants where table_schema = 'public'
      and grantee in ('anon','authenticated','service_role')
    group by table_name, grantee order by table_name, grantee`);
  if (grants.length) {
    push('-- table grants');
    for (const g of grants) push(`grant ${g.privs} on public."${g.table_name}" to ${g.grantee};`);
    push('');
  }

  const functionGrants = await q(`select p.proname, pg_get_function_identity_arguments(p.oid) as args, r.grantee,
      string_agg(r.privilege_type, ', ') as privs
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    join information_schema.routine_privileges r on r.routine_name = p.proname and r.specific_schema = 'public'
    where n.nspname = 'public' and p.prokind = 'f' and r.grantee in ('anon','authenticated','service_role')
    group by p.proname, p.oid, r.grantee order by p.proname, r.grantee`);
  if (functionGrants.length) {
    push('-- function grants');
    for (const g of functionGrants) push(`grant ${g.privs} on function public."${g.proname}"(${g.args}) to ${g.grantee};`);
    push('');
  }

  return out.join('\n');
}

// ---------------------------------------------------------------- data

async function tableRows(table) {
  const rows = await q(`select format('insert into public.%I select * from jsonb_populate_record(null::public.%I, %L) on conflict do nothing;', '${table}', '${table}', to_jsonb(t)) as line from public."${table}" t`);
  return rows.map((r) => r.line);
}

async function authRows() {
  const exists = await q(`select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users'`);
  if (exists.length === 0) return { lines: [], count: 0 };
  // name the columns explicitly: a fresh Supabase project has a slightly different
  // auth.users, and "insert ... select *" would break on it exactly when it matters
  const cols = (await q(`select column_name from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and is_generated = 'NEVER' order by ordinal_position`)).map((c) => c.column_name);
  const list = cols.map((c) => `"${c}"`).join(', ');
  const rows = await q(`select format('insert into auth.users (${list.replaceAll("'", "''")}) select ${list.replaceAll("'", "''")} from jsonb_populate_record(null::auth.users, %L) on conflict (id) do nothing;', to_jsonb(t)) as line from auth.users t`);
  const count = (await q(`select count(*)::int as n from auth.users`))[0].n;
  return { lines: rows.map((r) => r.line), count };
}

async function fullDump() {
  const schemaText = await structure();
  const tables = await q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' order by c.relname`);
  const lines = [];
  const counts = {};
  lines.push('-- every row. Foreign keys are already in place when this runs, so the order of');
  lines.push('-- tables does not matter and conflicts are skipped.');
  lines.push('begin;');
  for (const table of tables) {
    counts[table.relname] = (await q(`select count(*)::int as n from public."${table.relname}"`))[0].n;
    lines.push(`-- ${table.relname}: ${counts[table.relname]} rows`);
    lines.push(...(await tableRows(table.relname)));
  }
  const auth = await authRows();
  if (auth.lines.length) {
    lines.push(`-- auth.users: ${auth.count} rows, the logins themselves`);
    lines.push(...auth.lines);
  }
  lines.push('commit;');
  const today = new Date().toISOString().slice(0, 10);
  const text = `-- juice-menu full backup ${today}\n-- structure\n\n${schemaText}\n\n-- data\n\n${lines.join('\n')}\n`;
  return { text, counts, authUsers: auth.count, today, schemaText };
}

// ---------------------------------------------------------------- verify

async function verify(file) {
  const CHK = 'restore_chk';
  const full = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  const marker = full.indexOf('\n-- data\n');
  if (marker < 0) fail('no data section in ' + file);
  const lines = full.slice(marker).split('\n');
  const dataLines = lines.filter((l) => l.startsWith('insert into public.'));
  const authLines = lines.filter((l) => l.startsWith('insert into auth.'));
  const names = (await q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by c.relname`)).map((t) => t.relname);
  try {
    await q(`drop schema if exists ${CHK} cascade`);
    await q(`create schema ${CHK}`);
    for (const t of names) await q(`create table ${CHK}."${t}" (like public."${t}" including all)`);
    const rewritten = dataLines.map((l) => l.replaceAll('insert into public.', `insert into ${CHK}.`).replaceAll('null::public.', `null::${CHK}.`));
    let buf = [], bytes = 0;
    const flush = async () => { if (!buf.length) return; await q(['begin;', ...buf, 'commit;'].join('\n')); buf = []; bytes = 0; };
    for (const line of rewritten) { buf.push(line); bytes += line.length; if (bytes > 150000) await flush(); }
    await flush();
    const hashes = await q(names.map((t) => `select '${t}'::text t,
        (select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public."${t}" x)::text live_hash,
        (select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from ${CHK}."${t}" x)::text restored_hash`).join('\nunion all\n'));
    let authNote = '';
    if (authLines.length) {
      // prove the login rows are replayable, into a clone rather than the real auth schema
      const AUTHCHK = 'auth_chk';
      await q(`drop schema if exists ${AUTHCHK} cascade`);
      await q(`create schema ${AUTHCHK}`);
      await q(`create table ${AUTHCHK}.users (like auth.users including all)`);
      const rewrittenAuth = authLines.map((l) => l.replaceAll('insert into auth.users', `insert into ${AUTHCHK}.users`).replaceAll('null::auth.users', `null::${AUTHCHK}.users`));
      for (let i = 0; i < rewrittenAuth.length; i += 100) await q(['begin;', ...rewrittenAuth.slice(i, i + 100), 'commit;'].join('\n'));
      const authCount = (await q(`select count(*)::int n from ${AUTHCHK}.users`))[0].n;
      const liveAuth = (await q(`select count(*)::int n from auth.users`))[0].n;
      await q(`drop schema ${AUTHCHK} cascade`);
      authNote = `auth.users: ${authCount} of ${liveAuth} logins replayed into a clone, ${authCount === liveAuth ? 'all present' : 'MISSING ROWS'}`;
      if (authCount !== liveAuth) process.exitCode = 2;
    }
    const bad = hashes.filter((h) => h.live_hash !== h.restored_hash);
    console.log(bad.length === 0
      ? `MATCH: ${names.length} tables, ${dataLines.length} rows replayed, every row identical to the live table`
      : 'MISMATCH: ' + JSON.stringify(bad));
    if (authNote) console.log(authNote);
    if (bad.length) process.exitCode = 2;
  } finally {
    await q(`drop schema if exists ${CHK} cascade`);
  }
}

// ---------------------------------------------------------------- push

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function pushBackups(dir, retention) {
  const remote = process.env.BACKUP_REPO;
  if (!remote) fail('--push needs BACKUP_REPO (the private backup repo URL)');
  const work = path.join(dir, '.repo');
  if (!fs.existsSync(path.join(work, '.git'))) {
    fs.rmSync(work, { recursive: true, force: true });
    git(['clone', '--quiet', remote, work], dir);
  } else {
    git(['pull', '--quiet', '--ff-only'], work);
  }
  const files = fs.readdirSync(dir).filter((f) => /^juice-menu-\d{4}-\d{2}-\d{2}\.sql\.gz$/.test(f)).sort();
  for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(work, f));
  const cutoff = Date.now() - retention * 86400000;
  const old = files.filter((f) => new Date(f.slice(11, 21)).getTime() < cutoff);
  for (const f of old) fs.rmSync(path.join(work, f), { force: true });
  git(['add', '-A'], work);
  const status = git(['status', '--porcelain'], work);
  if (!status) { console.log('nothing new to commit'); return { pushed: 0, removed: old.length }; }
  git(['-c', 'user.name=juice-menu backup', '-c', 'user.email=backup@juice-menu.local', 'commit', '--quiet', '-m', `backup ${new Date().toISOString().slice(0, 10)}`], work);
  git(['push', '--quiet', 'origin', 'HEAD'], work);
  console.log(`pushed ${files.length} files, removed ${old.length} older than ${retention} days`);
  return { pushed: files.length, removed: old.length };
}

// ---------------------------------------------------------------- main

const verifyFile = opt('verify');
if (verifyFile) {
  await verify(verifyFile);
  process.exit(process.exitCode || 0);
}

if (flag('schema-only')) {
  const schemaText = await structure();
  const target = path.join(process.cwd(), 'supabase', 'schema.sql');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, schemaText + '\n');
  console.log(`wrote ${target}, ${schemaText.split('\n').length} lines`);
  process.exit(0);
}

const out = opt('out', process.env.BACKUP_DIR || '/tmp/backups');
const retention = Number(opt('retention', '14'));
fs.mkdirSync(out, { recursive: true });
const dump = await fullDump();
const file = path.join(out, `juice-menu-${dump.today}.sql.gz`);
fs.writeFileSync(file, zlib.gzipSync(Buffer.from(dump.text, 'utf8'), { level: 9 }));
const size = fs.statSync(file).size;
console.log(`wrote ${file} (${size} bytes compressed, ${dump.text.length} bytes raw)`);
console.log('rows: ' + JSON.stringify(dump.counts));
console.log(`auth.users: ${dump.authUsers}`);
fs.writeFileSync(path.join(out, 'last-run.json'), JSON.stringify({ at: new Date().toISOString(), file, size, rows: dump.counts, authUsers: dump.authUsers }, null, 1));
if (flag('push')) pushBackups(out, retention);
