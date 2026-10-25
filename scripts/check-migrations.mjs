// Static guard for supabase/migrations.
// Root cause of the Supabase Preview failure ("Remote migration versions not found
// in local migrations directory") was local files whose version prefixes did not
// match the versions recorded in the database. This script fails if that drifts again.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'supabase', 'migrations')
const registry = JSON.parse(fs.readFileSync(path.join(root, 'supabase', 'migrations.registry.json'), 'utf8')).migrations
const errors = []
const files = fs.readdirSync(dir).sort()
const seen = new Map()
for (const file of files) {
  const m = /^(\d{14})_([a-z0-9_]+)\.sql$/.exec(file)
  if (!m) { errors.push(`bad file name (need 14-digit version): ${file}`); continue }
  if (seen.has(m[1])) errors.push(`duplicate version ${m[1]}: ${seen.get(m[1])} and ${file}`)
  seen.set(m[1], file)
}
for (const r of registry) {
  const file = `${r.version}_${r.name}.sql`
  const p = path.join(dir, file)
  if (!fs.existsSync(p)) { errors.push(`missing local file for applied migration ${file}`); continue }
  const hash = crypto.createHash('md5').update(fs.readFileSync(p, 'utf8')).digest('hex')
  if (hash !== r.md5) errors.push(`${file} differs from the applied migration (md5 ${hash} != ${r.md5})`)
}
// config.toml must never target a persistent branch (production) with [remotes].
const configPath = path.join(root, 'supabase', 'config.toml')
if (fs.existsSync(configPath) && /^\s*\[remotes/m.test(fs.readFileSync(configPath, 'utf8'))) {
  errors.push('supabase/config.toml contains a [remotes] block: it would apply config/seed to a persistent branch')
}
const known = new Set(registry.map((r) => r.version))
const unapplied = [...seen.keys()].filter((v) => !known.has(v))
for (const v of unapplied) console.log(`note: ${seen.get(v)} is not in migrations.registry.json (new, unapplied migration)`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }
console.log(`OK: ${files.length} migrations, ${registry.length} match the applied registry`)
