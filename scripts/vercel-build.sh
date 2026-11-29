#!/bin/bash
#
# Vercel build entrypoint. Referenced by vercel.json's buildCommand.
#
# Applies pending database migrations before building, but ONLY on production
# builds. Preview and development deployments read the same DATABASE_URL as
# production (see the Neon variables in the Vercel project settings), so
# running migrations from a preview build would change the live database from
# a branch that has not been merged.
#
# If `migrate deploy` fails, the build fails and nothing is deployed. That is
# deliberate: shipping code whose tables do not exist is worse than not
# shipping. The previous setup had no migration step at all, which is how the
# login_attempt table came to exist only because someone ran `db push` by
# hand — and why a rebuilt database would have silently turned brute-force
# protection off.
set -euo pipefail

if [ "${VERCEL_ENV:-}" = "production" ]; then
  echo "▲ Production build — applying database migrations"
  npx prisma migrate deploy
else
  echo "▲ VERCEL_ENV=${VERCEL_ENV:-unset} — skipping migrations"
  echo "  (preview and development share the production database, so only"
  echo "   production builds are allowed to migrate it)"
fi

npx prisma generate
npx next build
