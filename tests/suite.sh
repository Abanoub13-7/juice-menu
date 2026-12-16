#!/bin/sh
# The gate. Runs the test shop's suite against BASE_URL and refuses to continue when it
# fails: a non-zero exit here stops the deploy.
#
# Keys: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (public), and the passwords of the two
# CI logins that belong to the test shop. There is no service role here: the suite signs in
# as those logins the ordinary way and can only touch the test shop.
set -e
BASE_URL=${BASE_URL:-https://juice-menu-staging-abn-code.vercel.app}
export BASE_URL
: "${VITE_SUPABASE_URL:?set VITE_SUPABASE_URL (see DEPLOY.md)}"
: "${VITE_SUPABASE_ANON_KEY:?set VITE_SUPABASE_ANON_KEY (see DEPLOY.md)}"
: "${SUPABASE_SERVICE_ROLE:?set SUPABASE_SERVICE_ROLE - used only to mint a session for the CI logins (see DEPLOY.md)}"
exec node tests/suite.mjs
