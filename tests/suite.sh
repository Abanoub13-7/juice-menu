#!/bin/sh
# The gate. Runs the test shop's suite against BASE_URL (staging by default) and refuses
# to continue when it fails: a non-zero exit here stops the deploy.
#
# Keys: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE must be in the
# environment (on this machine, `. /home/sandbox/viteenv.sh`). VERCEL_BYPASS carries the
# staging project's protection-bypass secret while the staging deployment is protected.
set -e
BASE_URL=${BASE_URL:-https://juice-menu-staging-abn-code.vercel.app}
export BASE_URL
: "${VITE_SUPABASE_URL:?set VITE_SUPABASE_URL (see DEPLOY.md)}"
: "${VITE_SUPABASE_ANON_KEY:?set VITE_SUPABASE_ANON_KEY (see DEPLOY.md)}"
: "${SUPABASE_SERVICE_ROLE:?set SUPABASE_SERVICE_ROLE (see DEPLOY.md)}"
exec node tests/suite.mjs
