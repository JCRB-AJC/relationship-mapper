// Removes stored integration credentials from the Neon `staging` branch.
//
// Why this exists: the staging branch is a clone of production, so it arrives
// holding real OAuth tokens and API keys (Zeffy, Claude). The staging site is
// a PUBLIC URL — no Vercel login — so nobody testing there should be able to
// reach the real Zeffy account.
//
// Staging has its own ENCRYPTION_KEY and cannot decrypt those values anyway,
// but "cannot decrypt" is a second line of defence. Deleting the rows makes
// the integrations read as simply not connected, which the app handles.
//
// This also runs automatically on every staging deploy, from
// scripts/vercel-build.sh, so a forgotten reset is cleaned up by the next merge
// to main. Running it by hand after a reset just brings that forward.
//
// It is hygiene, not protection, and nothing depends on it having been run:
// src/lib/integration-credentials.ts stops a copy of the app from USING a
// stored credential at all, so an un-scrubbed staging database cannot reach the
// real Zeffy or QuickBooks account either way. Do not describe a window of
// exposure — there is none for using the credentials, only for rows sitting in
// a table that staging cannot decrypt and the gate will not read.
//
// Usage: npm run db:scrub-staging
//
// Reads STAGING_DATABASE_URL and STAGING_DB_HOST from the local env files
// (both gitignored). It refuses to touch a database whose host is not
// STAGING_DB_HOST — a negative check alone is not enough for a command that
// deletes rows, so an unrecognised host stops it rather than being allowed
// through by default.
//
// Inside a Vercel build (VERCEL=1) there are no env files, so the project's
// own DATABASE_URL stands in for STAGING_DATABASE_URL. STAGING_DB_HOST is
// still required and still has to match, which is what keeps this from ever
// running against the live project: only the staging project has that
// variable set, and only to the staging branch's host.

import { readFileSync, existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const ENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local"];

function parseEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** Process env wins, then the first env file that declares the key. */
function lookup(key) {
  if (process.env[key]) return process.env[key].trim();
  for (const file of ENV_FILES) {
    const parsed = parseEnvFile(file);
    if (parsed[key]) return parsed[key].trim();
  }
  return null;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Neon's pooled host is the direct host with "-pooler" inserted. */
function endpointOf(host) {
  return host.replace(/-pooler(?=\.)/, "");
}

function fail(...lines) {
  for (const line of lines) console.error(line);
  process.exit(1);
}

// In a Vercel build the project's own connection IS the staging branch, and
// there are no env files to read. Deliberately narrow: outside a Vercel build
// DATABASE_URL is never consulted, so running this on a laptop can only ever
// hit the database STAGING_DATABASE_URL names.
//
// Worth knowing when reading the lookups below: importing @prisma/client above
// loads the repo's .env into process.env as a side effect, wherever this runs
// from. So `lookup` sees the repo's .env even with a different cwd, and the
// env-file loop is a fallback rather than the main path. Harmless — on Vercel
// the repo has no .env (it is gitignored) and dotenv never overwrites a value
// the platform already set — but it does mean a test that wants to hide
// STAGING_DATABASE_URL has to set it to "" rather than just unset it.
const inVercelBuild = process.env.VERCEL === "1";

const urlSource = lookup("STAGING_DATABASE_URL")
  ? "STAGING_DATABASE_URL"
  : "DATABASE_URL";

const url =
  lookup("STAGING_DATABASE_URL") ?? (inVercelBuild ? lookup("DATABASE_URL") : null);
const expectedHost = lookup("STAGING_DB_HOST");

if (!url) {
  fail(
    inVercelBuild
      ? "Neither STAGING_DATABASE_URL nor DATABASE_URL is set in this build."
      : "STAGING_DATABASE_URL is not set in any local env file.",
    "",
    "Copy the staging branch's connection string from the Neon console",
    "(Vercel -> Storage -> relationship-mapper-db -> Open in Neon -> staging",
    "-> Connect) and add it to .env:",
    "",
    '  STAGING_DATABASE_URL="postgresql://..."',
    '  STAGING_DB_HOST="ep-example-12345678.c-4.us-east-1.aws.neon.tech"'
  );
}

if (!expectedHost) {
  fail(
    inVercelBuild
      ? "STAGING_DB_HOST is not set on this Vercel project."
      : "STAGING_DB_HOST is not set in any local env file.",
    "",
    "It names the host this script is allowed to delete from. Without it",
    "there is nothing to check the connection against, so this script",
    "refuses to run rather than guess.",
    ...(inVercelBuild
      ? [
          "",
          "Set it to the staging branch's host on the staging project only:",
          "  vercel env add STAGING_DB_HOST --environment production --yes",
        ]
      : [])
  );
}

const actualHost = hostOf(url);
if (!actualHost) {
  fail(`${urlSource} is not a valid URL: ${url.slice(0, 30)}...`);
}

if (endpointOf(actualHost) !== endpointOf(expectedHost)) {
  // Named by source, because in a staging build the value came from
  // DATABASE_URL and saying STAGING_DATABASE_URL would send whoever is
  // reading the build log looking for a variable that is not set.
  fail(
    `Refusing to run: ${urlSource} does not point at the staging branch.`,
    "",
    `  STAGING_DB_HOST expects: ${endpointOf(expectedHost)}`,
    `  ${urlSource} is: ${endpointOf(actualHost)}`,
    "",
    "This script deletes rows. It will not do that to a database it cannot",
    "positively identify as staging."
  );
}

// --check-only stops here: the identification passed, so report it and exit
// without connecting or deleting anything. Two reasons it exists:
//
//   - it makes the guard above testable on its own. The tests that assert a
//     correct connection string gets PAST the guard used to let the script run
//     on to a real connection attempt against a fake Neon hostname, so they
//     depended on DNS timing and failed intermittently at 5s.
//   - it is a safe way to check this machine's configuration is right without
//     touching the database: npm run db:scrub-staging -- --check-only
if (process.argv.includes("--check-only")) {
  console.log(`Identified: ${endpointOf(actualHost)} (staging) — from ${urlSource}`);
  console.log("--check-only: nothing connected, nothing deleted.");
  process.exit(0);
}

const prisma = new PrismaClient({ datasources: { db: { url } } });

try {
  const before = await prisma.integrationToken.findMany({ select: { provider: true } });
  console.log(`Target: ${endpointOf(actualHost)} (staging)`);
  console.log(
    `Integration tokens found: ${before.map((r) => r.provider).join(", ") || "(none)"}`
  );

  const { count } = await prisma.integrationToken.deleteMany({});
  const remaining = await prisma.integrationToken.count();

  console.log(`Deleted: ${count}`);
  console.log(`Remaining: ${remaining}`);

  if (remaining !== 0) {
    console.error("Tokens are still present — the scrub did not work.");
    process.exit(1);
  }

  const [people, users, donations] = await Promise.all([
    prisma.people.count(),
    prisma.user.count(),
    prisma.donation.count(),
  ]);
  console.log(
    `Staging still holds — people: ${people}, users: ${users}, donations: ${donations}`
  );
  console.log("Staging integration credentials removed.");
} finally {
  await prisma.$disconnect();
}
