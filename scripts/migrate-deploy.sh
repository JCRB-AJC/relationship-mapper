#!/bin/bash
#
# Runs `prisma migrate deploy`, retrying only when the database could not be
# reached.
#
# Why this exists: migrations connect through DIRECT_URL, the UNPOOLED Neon
# endpoint. Nothing else uses it — the running app connects through the pooled
# one — so it is suspended almost all the time and has to cold-start on every
# deploy. On 2026-11-30 it did not wake inside Prisma's five-second connect
# timeout and a production build failed with P1001, five seconds after it
# started. Re-running the identical build immediately afterwards succeeded.
#
# A deploy that fails because the database was asleep is a false alarm, and a
# false alarm is expensive here: it looks exactly like a broken deploy to
# whoever is watching.
#
# What this deliberately does NOT do: retry a migration that failed on its own
# SQL. That failure is real, it will repeat, and retrying only delays the build
# while burying the error further up the log. Only connection errors are
# retried — everything else fails immediately, as before.
#
# A genuinely broken migration still fails the build and still stops the
# deploy. That property is the whole point of running migrations here and is
# not weakened by this file.
set -uo pipefail

ATTEMPTS="${MIGRATE_RETRY_ATTEMPTS:-3}"
DELAY="${MIGRATE_RETRY_DELAY:-5}"

# Prisma's connection-failure codes:
#   P1001 — can't reach the database server (the cold-start case)
#   P1017 — server has closed the connection
RETRYABLE='P1001|P1017'

attempt=1
while :; do
  output="$(npx prisma migrate deploy 2>&1)"
  status=$?

  printf '%s\n' "$output"

  if [ "$status" -eq 0 ]; then
    exit 0
  fi

  if ! printf '%s' "$output" | grep -qE "$RETRYABLE"; then
    echo "▲ Migration failed for a reason retrying cannot fix — stopping." >&2
    exit "$status"
  fi

  if [ "$attempt" -ge "$ATTEMPTS" ]; then
    echo "▲ Database still unreachable after ${ATTEMPTS} attempts — failing the build." >&2
    exit "$status"
  fi

  echo "▲ Database unreachable (attempt ${attempt}/${ATTEMPTS}) — retrying in ${DELAY}s…"
  attempt=$((attempt + 1))
  sleep "$DELAY"
done
