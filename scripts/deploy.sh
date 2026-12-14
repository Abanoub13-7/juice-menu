#!/bin/sh
# The only supported way to production.
#
# Production deploys automatically from `main`: the Vercel git pipeline builds every push.
# Nothing here can refuse a push, so the gate runs first and the push only happens when it
# exits zero. Run it as `npm run deploy` (npm also runs the same gate as `predeploy`, so the
# gate runs twice; that is deliberate and harmless) or as `sh scripts/deploy.sh` with the
# keys in the environment, as DEPLOY.md says.
set -e
sh tests/suite.sh
echo "-- the gate passed; pushing to main"
git push origin HEAD:main
