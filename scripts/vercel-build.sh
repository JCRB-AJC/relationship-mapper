#!/bin/bash
#
# Vercel build entrypoint. Referenced by vercel.json's buildCommand.
#
# Applies pending database migrations before building, but ONLY on production
# builds. Previews now carry their own Preview-scoped DATABASE_URL pointing at
# the Neon `dev` branch, but development deployments still read the production
# one, and a migration belongs to a merged branch either way — running one
# from an unmerged branch is how live donor data gets changed by accident.
#
# If `migrate deploy` fails, the build fails and nothing is deployed. That is
# deliberate: shipping code whose tables do not exist is worse than not
# shipping. The previous setup had no migration step at all, which is how the
# login_attempt table came to exist only because someone ran `db push` by
# hand — and why a rebuilt database would have silently turned brute-force
# protection off.
#
# The migration itself runs through scripts/migrate-deploy.sh, which retries
# only when the database could not be reached — see the comment there. A
# migration that fails on its own SQL still fails the build immediately.
set -euo pipefail

if [ "${VERCEL_ENV:-}" = "production" ]; then
  echo "▲ Production build — applying database migrations"
  bash "$(dirname "$0")/migrate-deploy.sh"
else
  echo "▲ VERCEL_ENV=${VERCEL_ENV:-unset} — skipping migrations"
  echo "  (previews use the Neon dev branch and development still uses the"
  echo "   production database; only production builds may migrate)"
fi

npx prisma generate
npx next build
