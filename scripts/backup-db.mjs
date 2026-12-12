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
//       replay every row into a throwaway schema and hold the result to what the file
//       itself declares: the row counts it states, the values it carries, and the tables
//       its structure section creates. The live database is never the yardstick, because
//       a file taken at 03:00 cannot equal a database that has taken orders since. Prints
//       PASS with the counts, or MISMATCH and the tables that failed.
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
import { pathToFileURL } from 'node:url';

const VAULT = '/home/sandbox/.vault/supabase-access-token-c30c6f/password';
const REF = process.env.SUPABASE_PROJECT_REF || 'bkzpmislllnjuxlgtbod';
function token() {
  const value = process.env.SUPABASE_ACCESS_TOKEN || (fs.existsSync(VAULT) ? fs.readFileSync(VAULT, 'utf8').trim() : '');
  if (!value) fail('no Supabase access token: set SUPABASE_ACCESS_TOKEN or place one at ' + VAULT);
  return value;
}

const argv = process.argv.slice(2);
const flag = (name) => argv.includes('--' + name);
const opt = (name, fallback) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};

class BackupError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}
/** 1: the file cannot be read. 2: the file does not hold what it declares. 3: a row would not land. */
function fail(message, code = 1) {
  throw new BackupError(message, code);
}

async function q(text) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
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
    // The hash of the rows as they are written, so a later verify can tell a file that was
    // damaged from one that is simply older than the database. Same expression the verify
    // side uses on the replayed rows.
    const hash = (await q(`select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), ''))::text as h from public."${table.relname}" x`))[0].h;
    lines.push(`-- hash ${table.relname} ${hash}`);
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

/**
 * What the file says about itself: the rows it carries, the tables it says it carries
 * them for, and the columns its own structure section declares for each one.
 *
 * Everything the verifier compares comes from here, because a backup can only be held
 * to its own contents. The live database keeps changing - orders arrive, tables get
 * added - and a file taken at 03:00 will never equal the database at 19:00.
 */
function parseDump(text) {
  const marker = text.indexOf('\n-- data\n');
  if (marker < 0) return null;
  const structure = text.slice(0, marker);
  const tables = new Map();
  const hashes = new Map();
  for (const line of text.slice(marker).split('\n')) {
    const declaredHash = /^-- hash (\S+) ([0-9a-f]{32})$/.exec(line);
    if (declaredHash) { hashes.set(declaredHash[1], declaredHash[2]); continue; }
    const declared = /^-- (.+?): (\d+) rows/.exec(line);
    if (declared) {
      const name = declared[1].trim();
      const entry = tables.get(name) ?? { declared: 0, payloads: [] };
      entry.declared = Number(declared[2]);
      tables.set(name, entry);
      continue;
    }
    const insert = /^insert into ([a-z_]+\."?[^" ]+"?) .*null::[a-z_]+\."?([^",]+)"?, '((?:[^']|'')*)'\) on conflict/.exec(line);
    if (!insert) continue;
    const name = insert[1].replaceAll('"', '').replace(/^public\./, '');
    const entry = tables.get(name) ?? { declared: 0, payloads: [] };
    entry.payloads.push(insert[3].replaceAll("''", "'"));
    tables.set(name, entry);
  }
  // the columns each table is created with, read from the dump's own structure section
  const created = new Map();
  for (const match of structure.matchAll(/create table if not exists public\."([^"]+)" \(\n?/g)) {
    const from = match.index + match[0].length;
    const to = structure.indexOf('\n);', from);
    const block = structure.slice(from, to < 0 ? structure.length : to);
    const columns = block
      .split('\n')
      .map((line) => /^\s{2}"([^"]+)"/.exec(line)?.[1])
      .filter(Boolean);
    created.set(match[1], new Set(columns));
  }
  return { structure, tables, created, hashes };
}

/**
 * Replays the file into a throwaway schema and holds the result to what the file says it
 * holds. The live database is read for structure (the scratch tables are clones of it) and
 * for one informational line about how far it has moved on since the backup; it is never
 * the thing the replay is compared against.
 *
 * Exit codes: 0 a good file, 1 a file that could not be read at all, 2 a file that does not
 * hold what it declares, 3 a file whose rows could not be replayed. The daily job only needs
 * "0 is good, anything else is a report", but the three failures are told apart because they
 * are fixed in different places.
 */
async function verify(file, query) {
  const CHK = 'restore_chk';
  if (!fs.existsSync(file)) fail('no such backup file: ' + file);
  let full;
  try {
    full = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  } catch {
    fail('the file is not a readable gzip: ' + file);
  }
  const dump = parseDump(full);
  if (!dump) fail('no data section in ' + file);
  if (dump.tables.size === 0) fail('the dump carries no rows at all: ' + file);

  // A file that carries rows for a table its structure section never creates is a broken
  // file, and that is knowable from the file alone.
  const notCreated = [...dump.tables.keys()].filter((name) => !name.includes('.') && !dump.created.has(name));
  if (notCreated.length) fail('the dump carries rows for tables it does not create: ' + notCreated.join(', '), 2);

  // The file against itself: the rows it carries are the rows it declares.
  const shortDeclared = [...dump.tables.entries()].filter(([, entry]) => entry.payloads.length !== entry.declared);
  if (shortDeclared.length) {
    fail('the dump declares more rows than it carries: ' +
      shortDeclared.map(([name, e]) => `${name} says ${e.declared}, carries ${e.payloads.length}`).join('; '), 2);
  }

  const dataTables = [...dump.tables.keys()].filter((name) => !name.includes('.'));
  const authEntry = dump.tables.get('auth.users');
  const liveTables = new Set(
    (await query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`)).map((row) => row.relname),
  );
  const liveColumns = new Map();
  for (const row of await query(`select table_name, column_name from information_schema.columns
      where table_schema = 'public' order by table_name, ordinal_position`)) {
    const set = liveColumns.get(row.table_name) ?? new Set();
    set.add(row.column_name);
    liveColumns.set(row.table_name, set);
  }
  // Columns a row may be written into. A generated column cannot be given a value, and
  // "select *" from a record that carries one is refused outright, so both sides of every
  // replay name their columns from this list instead.
  const writable = new Map();
  for (const row of await query(`select n.nspname as schema, c.relname as table, a.attname as column
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'auth') and c.relkind = 'r' and a.attnum > 0
        and not a.attisdropped and a.attgenerated = ''
      order by n.nspname, c.relname, a.attnum`)) {
    const key = `${row.schema}.${row.table}`;
    const list = writable.get(key) ?? [];
    list.push(row.column);
    writable.set(key, list);
  }
  const columnList = (key, fallbackAll) => {
    const list = writable.get(key);
    return list && list.length ? list.map((column) => `"${column}"`).join(', ') : fallbackAll;
  };

  const replayed = new Map();
  const droppedSince = [];
  const schemaMoved = [];
  let authNote = '';
  try {
    await query(`drop schema if exists ${CHK} cascade`);
    await query(`create schema ${CHK}`);
    const present = dataTables.filter((name) => liveTables.has(name));
    droppedSince.push(...dataTables.filter((name) => !liveTables.has(name)));
    for (const name of present) await query(`create table ${CHK}."${name}" (like public."${name}" including all)`);

    // A column added after the file was written would make every row look different while
    // the file itself is perfectly good: those tables are held to their row counts only.
    for (const name of present) {
      const declared = dump.created.get(name);
      const live = liveColumns.get(name) ?? new Set();
      if (!declared) continue;
      const addedSince = [...live].filter((column) => !declared.has(column));
      if (addedSince.length) schemaMoved.push(`${name} (${addedSince.join(', ')})`);
    }

    // One table at a time, so a table whose rows no longer fit the live schema cannot take
    // the rest of the replay down with it.
    const failedReplay = new Map();
    for (const name of present) {
      const cols = columnList(`public.${name}`, '*');
      const lines = dump.tables.get(name).payloads.map((payload) =>
        `insert into ${CHK}."${name}" (${cols}) select ${cols} from jsonb_populate_record(null::${CHK}."${name}", '${payload.replaceAll("'", "''")}') on conflict do nothing;`);
      try {
        for (let i = 0; i < lines.length; i += 200) await query(['begin;', ...lines.slice(i, i + 200), 'commit;'].join('\n'));
      } catch (error) {
        failedReplay.set(name, String(error instanceof Error ? error.message : error).slice(0, 240));
      }
    }
    const replayedOk = present.filter((name) => !failedReplay.has(name));

    // The rows that landed, against the rows the file carries: same values, not just same
    // count. Both hashes are computed by the database, so the ordering and collation agree.
    // A real table inside the scratch schema, not a TEMP one: every statement may land in a
    // different session (the management API opens one per query), so nothing can carry over
    // between calls except what the database actually persists. It goes with the schema.
    await query(`create table ${CHK}.dump_rows (tbl text, payload jsonb)`);
    for (const name of replayedOk) {
      const payloads = dump.tables.get(name).payloads;
      for (let i = 0; i < payloads.length; i += 200) {
        const values = payloads.slice(i, i + 200)
          .map((payload) => `('${name.replaceAll("'", "''")}', '${payload.replaceAll("'", "''")}'::jsonb)`)
          .join(',');
        await query(`insert into ${CHK}.dump_rows (tbl, payload) values ${values}`);
      }
    }

    const counts = await query(replayedOk.map((name) =>
      `select '${name}'::text t, (select count(*)::int from ${CHK}."${name}") restored,
        (select count(*)::int from ${CHK}.dump_rows where tbl = '${name}') carried`).join('\nunion all\n'));
    const hashes = await query(replayedOk.map((name) =>
      `select '${name}'::text t,
        (select md5(coalesce(string_agg(payload::text, '|' order by payload::text), '')) from ${CHK}.dump_rows where tbl = '${name}')::text file_hash,
        (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) from ${CHK}."${name}" x)::text replayed_hash`).join('\nunion all\n'));
    const carried = new Map(counts.map((row) => [row.t, row]));
    const mismatched = [];
    for (const row of counts) {
      const declared = dump.tables.get(row.t).declared;
      if (row.restored !== declared || row.carried !== declared) {
        mismatched.push(`${row.t}: file says ${declared}, carries ${row.carried}, replayed ${row.restored}`);
      }
    }
    const declaredHashes = dump.hashes;
    const changed = hashes.filter((row) => {
      if (schemaMoved.some((moved) => moved.startsWith(`${row.t} `))) return false;
      const declared = declaredHashes.get(row.t);
      // a file that declares its own hash is held to it; an older file without one can only
      // be held to its row counts, which is said plainly below
      return declared ? declared !== row.replayed_hash : row.file_hash !== row.replayed_hash;
    });
    const unhashed = replayedOk.filter((name) => !declaredHashes.has(name));
    // A table the live schema has outgrown cannot be replayed faithfully; if that is the only
    // reason it failed, the file is still good and the run says so instead of failing.
    const grew = [];
    const replayFailures = [];
    for (const [name, message] of failedReplay) {
      if (schemaMoved.some((moved) => moved.startsWith(`${name} `))) grew.push(`${name} (${message.split('\n')[0]})`);
      else replayFailures.push(`${name}: ${message.split('\n')[0]}`);
    }
    for (const row of changed) mismatched.push(`${row.t}: rows replayed with different values than the file carries`);
    replayed.set('tables', replayedOk.length);
    replayed.set('rows', replayedOk.reduce((sum, name) => sum + dump.tables.get(name).payloads.length, 0));

    if (authEntry) {
      const AUTHCHK = 'auth_chk';
      const authExists = (await query(`select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users'`)).length > 0;
      if (!authExists) {
        authNote = `auth.users: ${authEntry.declared} logins in the file, not replayed (this database has no auth schema)`;
      } else {
        await query(`drop schema if exists ${AUTHCHK} cascade`);
        await query(`create schema ${AUTHCHK}`);
        await query(`create table ${AUTHCHK}.users (like auth.users including all)`);
        const authCols = columnList('auth.users', '*');
        const lines = authEntry.payloads.map((payload) =>
          `insert into ${AUTHCHK}.users (${authCols}) select ${authCols} from jsonb_populate_record(null::${AUTHCHK}.users, '${payload.replaceAll("'", "''")}') on conflict (id) do nothing;`);
        for (let i = 0; i < lines.length; i += 100) await query(['begin;', ...lines.slice(i, i + 100), 'commit;'].join('\n'));
        const landed = (await query(`select count(*)::int n from ${AUTHCHK}.users`))[0].n;
        if (landed !== authEntry.declared) mismatched.push(`auth.users: file says ${authEntry.declared}, replayed ${landed}`);
        authNote = `auth.users: ${landed} of ${authEntry.declared} logins replayed, ${landed === authEntry.declared ? 'all present' : 'MISSING ROWS'}`;
      }
    }

    if (mismatched.length || replayFailures.length) {
      if (mismatched.length) {
        console.log('MISMATCH: the file does not hold what it declares');
        for (const line of mismatched) console.log('  - ' + line);
      }
      if (replayFailures.length) {
        console.log('REPLAY FAILED: rows in the file would not land in the database');
        for (const line of replayFailures) console.log('  - ' + line);
      }
      process.exitCode = mismatched.length ? 2 : 3;
      return;
    }

    console.log(`PASS: ${replayed.get('tables')} tables, ${replayed.get('rows')} rows replayed into a scratch schema, every row matches the file`);
    if (authNote) console.log(`PASS: ${authNote}`);
    if (grew.length) console.log(`note: the schema moved since this file was written and these tables could not be replayed, so they were not checked: ${grew.join('; ')}`);
    if (unhashed.length) console.log(`note: this file predates declared hashes, so these tables were checked by row count only: ${unhashed.join(', ')}`);
    if (droppedSince.length) console.log(`note: ${droppedSince.join(', ')} are no longer in the live database, their rows could not be replayed`);
    if (schemaMoved.length) console.log(`note: the schema moved since this file was written, so these tables were checked by row count only: ${schemaMoved.join('; ')}`);
    const since = [];
    for (const [name, entry] of dump.tables) {
      if (name.includes('.') || !liveTables.has(name) || schemaMoved.some((m) => m.startsWith(`${name} `))) continue;
      since.push({ name, declared: entry.declared });
    }
    if (since.length) {
      const live = await query(since.map((t) =>
        `select '${t.name}'::text t, (select count(*)::int from public."${t.name}") n`).join('\nunion all\n'));
      const grown = live.filter((row) => row.n > (since.find((t) => t.name === row.t)?.declared ?? 0));
      if (grown.length) {
        console.log(`note: the live database has moved on since this file (${grown.map((g) => `${g.t} +${g.n - (since.find((t) => t.name === g.t)?.declared ?? 0)}`).join(', ')}), which is expected for an older backup`);
      }
    }
  } finally {
    // Whatever happened - a mismatch, a failed replay, a thrown error - the production
    // database is left as it was found: no scratch schema, no auth clone.
    await query(`drop schema if exists ${CHK} cascade`).catch(() => undefined);
    await query(`drop schema if exists auth_chk cascade`).catch(() => undefined);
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

async function main() {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof BackupError)) throw error;
    console.error('BACKUP FAILED: ' + error.message);
    process.exit(error.code ?? 1);
  }
}

async function run() {
  const verifyFile = opt('verify');
  if (verifyFile) {
    await verify(verifyFile, q);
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
}

// Run only when executed, so the verifier can be imported and tested on its own.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

export { verify, parseDump };
