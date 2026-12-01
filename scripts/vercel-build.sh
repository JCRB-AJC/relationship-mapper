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

# Generated before anything that connects, because the scrub step below is a
# Node script that imports @prisma/client. `postinstall` normally generates it
# already; this makes the build independent of that.
npx prisma generate

if [ "${VERCEL_ENV:-}" = "production" ]; then
  echo "▲ Production build — applying database migrations"
  bash "$(dirname "$0")/migrate-deploy.sh"

  # The staging project's deployments are its own production deployments —
  # that is what makes them public — so VERCEL_ENV is "production" on both
  # projects and cannot tell them apart. NEXT_PUBLIC_ENVIRONMENT_NAME can: it
  # is set only on copies of the app, and it is the same variable that draws
  # the warning banner.
  #
  # A "Reset from parent" on the staging branch re-copies production's real
  # integration credentials into a database served from a public URL. Doing
  # this on every deploy means a forgotten manual scrub is cleaned up by the
  # next merge instead of lingering indefinitely.
  #
  # Two outcomes, deliberately different:
  #
  #   STAGING_DB_HOST set, scrub fails  -> fail the build. The script refuses
  #     any database it cannot positively identify as staging, so a failure
  #     means the identification is wrong. Shipping a public site full of live
  #     credentials is worse than not shipping.
  #
  #   STAGING_DB_HOST absent            -> warn and carry on. The feature is
  #     not configured rather than broken, and failing every staging deploy
  #     over missing hygiene config would be worse than skipping it.
  #     src/lib/integration-credentials.ts already stops the app USING a
  #     cloned credential, which is the protection that matters.
  #
  # Migrations run first, so the database is already awake by this point.
  if [ -n "${NEXT_PUBLIC_ENVIRONMENT_NAME:-}" ]; then
    if [ -n "${STAGING_DB_HOST:-}" ]; then
      echo "▲ ${NEXT_PUBLIC_ENVIRONMENT_NAME} build — removing cloned integration credentials"
      node "$(dirname "$0")/scrub-staging-tokens.mjs"
    else
      echo "▲ ${NEXT_PUBLIC_ENVIRONMENT_NAME} build — SKIPPING the credential scrub"
      echo "  STAGING_DB_HOST is not set on this project, so the staging"
      echo "  database cannot be positively identified and nothing will be"
      echo "  deleted. Set it to the staging branch's Neon host to turn this"
      echo "  on. The app still refuses to use cloned credentials either way"
      echo "  (src/lib/integration-credentials.ts)."
    fi
  fi
else
  echo "▲ VERCEL_ENV=${VERCEL_ENV:-unset} — skipping migrations"
  echo "  (previews use the Neon dev branch and development still uses the"
  echo "   production database; only production builds may migrate)"
fi

npx next build
