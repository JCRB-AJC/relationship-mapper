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
// RUN THIS AFTER EVERY "Reset from parent" on the staging branch. A reset
// copies production again, tokens included.
//
// Usage: npm run db:scrub-staging
//
// Reads STAGING_DATABASE_URL and STAGING_DB_HOST from the local env files
// (both gitignored). It refuses to touch a database whose host is not
// STAGING_DB_HOST — a negative check alone is not enough for a command that
// deletes rows, so an unrecognised host stops it rather than being allowed
// through by default.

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

const url = lookup("STAGING_DATABASE_URL");
const expectedHost = lookup("STAGING_DB_HOST");

if (!url) {
  fail(
    "STAGING_DATABASE_URL is not set in any local env file.",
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
    "STAGING_DB_HOST is not set in any local env file.",
    "",
    "It names the host this script is allowed to delete from. Without it",
    "there is nothing to check STAGING_DATABASE_URL against, so this script",
    "refuses to run rather than guess."
  );
}

const actualHost = hostOf(url);
if (!actualHost) {
  fail(`STAGING_DATABASE_URL is not a valid URL: ${url.slice(0, 30)}...`);
}

if (endpointOf(actualHost) !== endpointOf(expectedHost)) {
  fail(
    "Refusing to run: STAGING_DATABASE_URL does not point at the staging branch.",
    "",
    `  STAGING_DB_HOST expects: ${endpointOf(expectedHost)}`,
    `  STAGING_DATABASE_URL is: ${endpointOf(actualHost)}`,
    "",
    "This script deletes rows. It will not do that to a database it cannot",
    "positively identify as staging."
  );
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
