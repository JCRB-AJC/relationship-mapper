// Refuses to run a destructive database command unless every local env file
// points at the development branch.
//
// Why this exists: for most of this project's life, local `.env` held the
// PRODUCTION connection string, so `db:push`, `db:seed` and `setup` were one
// keystroke away from rewriting live donor data. Issue #52 moved local
// development onto a Neon branch. This guard is what stops it drifting back,
// because the failure is silent — a command that hits production looks
// exactly like one that hits the dev branch, right up until it doesn't.
//
// How it decides: `.env` declares DEV_DB_HOST, the hostname of the dev
// branch. Every DATABASE_URL and DIRECT_URL found in any local env file must
// point at that host. A hostname is not a credential, so nothing secret is
// involved and nothing about the database is committed — DEV_DB_HOST lives
// only in the untracked `.env`.
//
// It checks every file rather than just the effective value on purpose.
// `vercel env pull` writes production values into `.env.local`, which takes
// precedence over `.env` in Next.js but not in the Prisma CLI — so "which
// one wins" differs by tool, and the only safe answer is that no file on a
// developer's machine should point anywhere but the dev branch. That is also
// exactly what issue #52 asked for: production credentials off the laptop.

import { existsSync, readFileSync } from "node:fs";

const ENV_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
];

const URL_VARS = ["DATABASE_URL", "DIRECT_URL", "DATABASE_URL_UNPOOLED"];

/** Minimal env parser: KEY=value, tolerating quotes, comments, `export `. */
function parseEnv(text) {
  const out = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.replace(/^export\s+/, "").match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[match[1]] = value;
  }
  return out;
}

/** The hostname of a Postgres URL, without the credentials in front of it. */
function hostOf(url) {
  const match = url.match(/@([^/:?]+)/);
  return match ? match[1] : null;
}

/** A Neon host minus the -pooler suffix, so both forms compare equal. */
function endpointOf(host) {
  return host.replace(/-pooler(?=\.)/, "");
}

function fail(lines) {
  console.error("\n  REFUSING TO RUN — this command writes to a database.\n");
  for (const line of lines) console.error("  " + line);
  console.error(
    "\n  If you genuinely mean to change production, do it through a migration\n" +
      "  and a pull request, never through this command.\n\n" +
      '  To override anyway: ALLOW_NON_DEV_DB="yes-i-mean-production" npm run ...\n'
  );
  process.exit(1);
}

// A deliberate override, for the rare case of pointing a command at another
// database on purpose. Spelled out in full so it cannot be typed by accident
// or left in a shell profile without noticing.
const OVERRIDE = "yes-i-mean-production";
if (process.env.ALLOW_NON_DEV_DB === OVERRIDE) {
  console.warn(
    "\n  WARNING: ALLOW_NON_DEV_DB is set. This command may write to a\n" +
      "  database that is not the dev branch, including the live one.\n"
  );
  process.exit(0);
}
if (process.env.ALLOW_NON_DEV_DB) {
  console.error(
    `\n  ALLOW_NON_DEV_DB is set but not to "${OVERRIDE}", so it does nothing.\n`
  );
}

const files = ENV_FILES.filter(existsSync);
if (files.length === 0) {
  fail([
    "No local env file found, so there is no way to tell which database",
    "this would hit. Create .env from .env.example first.",
  ]);
}

const parsed = {};
for (const file of files) parsed[file] = parseEnv(readFileSync(file, "utf8"));

// DEV_DB_HOST may be declared in any of the files; the first one wins.
let expected = null;
let declaredIn = null;
for (const file of files) {
  if (parsed[file].DEV_DB_HOST) {
    expected = parsed[file].DEV_DB_HOST.trim();
    declaredIn = file;
    break;
  }
}

if (!expected) {
  fail([
    "DEV_DB_HOST is not set in any local env file.",
    "",
    "Add it to .env, set to the hostname of your Neon dev branch — the part",
    "of the connection string between '@' and '/', with no credentials:",
    "",
    '  DEV_DB_HOST="ep-example-12345678.c-4.us-east-1.aws.neon.tech"',
    "",
    "See .env.example and the Database Branches section of CLAUDE.md.",
  ]);
}

const expectedEndpoint = endpointOf(expected);
const problems = [];

for (const file of files) {
  for (const key of URL_VARS) {
    const value = parsed[file][key];
    if (!value) continue;

    const host = hostOf(value);
    if (!host) {
      problems.push(`${file}: ${key} is not a connection string this can read`);
      continue;
    }
    if (endpointOf(host) !== expectedEndpoint) {
      problems.push(`${file}: ${key} points at ${host}`);
    }
  }
}

if (problems.length > 0) {
  fail([
    `DEV_DB_HOST (in ${declaredIn}) expects the dev branch:`,
    `  ${expectedEndpoint}`,
    "",
    "But these point somewhere else:",
    ...problems.map((p) => "  " + p),
    "",
    "If one of those is production, that is the bug this guard exists for.",
    "`vercel env pull` writes production values into a local env file, and",
    "which file wins differs between Next.js and the Prisma CLI — so remove",
    "or correct it rather than relying on precedence.",
  ]);
}

console.log(
  `  Database target OK — all local env files point at ${expectedEndpoint}`
);
