#!/usr/bin/env bash
# Runs the create-shop handler tests. Needs node and npx tsc (the repo already has typescript).
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${TMPDIR:-/tmp}/fn-build"
rm -rf "$out"
npx --no-install tsc supabase/functions/create-shop/handler.ts \
  --outDir "$out" --target es2022 --module es2022 --moduleResolution bundler --skipLibCheck
FN_HANDLER="$out/handler.js" node tests/function/create_shop_handler.test.mjs
