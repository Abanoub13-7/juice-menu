#!/usr/bin/env bash
# Full backup of the Supabase database to a local file (the free plan has no backups).
# Needs: pg_dump (PostgreSQL client tools) on your computer.
# The connection string is NOT in this file. Put it in an environment variable:
#   export SUPABASE_DB_URL='postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres'
# (Supabase dashboard > Project Settings > Database > Connection string > URI)
# Never commit the string, never paste it in chat.
set -euo pipefail
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "Set SUPABASE_DB_URL first (see the comments at the top of this file)." >&2
  exit 1
fi
out="backup-$(date +%Y%m%d-%H%M%S).sql"
pg_dump "$SUPABASE_DB_URL" --no-owner --no-privileges --schema=public --file="$out"
echo "Saved $out ($(wc -c < "$out") bytes). Keep it somewhere safe, outside the repo."
