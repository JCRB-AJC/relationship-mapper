import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Tests scripts/check-db-target.mjs, the guard that stops a destructive
 * database command from running against anything but the dev branch
 * (issue #52).
 *
 * Run as a subprocess against fixture env files rather than by importing the
 * logic, because the thing worth testing is the behaviour at the moment it
 * matters: does `npm run db:push` stop, and does it say why. A unit test of a
 * host comparison would pass while the script still exited 0.
 */

const SCRIPT = path.join(process.cwd(), "scripts", "check-db-target.mjs");

const DEV_HOST = "ep-dev-00000000.c-4.us-east-1.aws.neon.tech";
const PROD_HOST = "ep-live-11111111.c-4.us-east-1.aws.neon.tech";

const devUrl = (host = DEV_HOST) => `postgresql://u:p@${host}/neondb?sslmode=require`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "db-target-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(file: string, contents: string) {
  writeFileSync(path.join(dir, file), contents);
}

/**
 * Runs the guard and returns its exit code and combined output.
 *
 * spawnSync rather than execFileSync because the guard writes its refusals
 * to stderr and its override warning to stderr too — an earlier version of
 * this helper captured only stdout and reported an empty string for a run
 * that had in fact printed a warning.
 */
function run(env: Record<string, string> = {}): { code: number; output: string } {
  const result = spawnSync("node", [SCRIPT], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

  return {
    code: result.status ?? -1,
    output: (result.stdout ?? "") + (result.stderr ?? ""),
  };
}

describe("check-db-target", () => {
  it("passes when every env file points at the dev branch", () => {
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl()}"\nDIRECT_URL="${devUrl()}"\n`);

    const { code, output } = run();

    expect(code).toBe(0);
    expect(output).toContain("Database target OK");
  });

  it("treats the -pooler host as the same endpoint", () => {
    // Neon gives a pooled and a direct host for one branch; they differ by
    // that suffix alone, and failing on it would make the guard unusable.
    const pooled = DEV_HOST.replace(".c-4", "-pooler.c-4");
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl(pooled)}"\nDIRECT_URL="${devUrl()}"\n`);

    expect(run().code).toBe(0);
  });

  it("refuses when DATABASE_URL points at another database", () => {
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl(PROD_HOST)}"\n`);

    const { code, output } = run();

    expect(code).toBe(1);
    expect(output).toContain("REFUSING TO RUN");
    expect(output).toContain(PROD_HOST);
  });

  it("refuses when a second env file shadows the first with another database", () => {
    // The real regression: `vercel env pull` writes production values into
    // .env.local, which outranks .env in Next.js but not in the Prisma CLI.
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl()}"\n`);
    write(".env.local", `DATABASE_URL="${devUrl(PROD_HOST)}"\n`);

    const { code, output } = run();

    expect(code).toBe(1);
    expect(output).toContain(".env.local");
  });

  it("refuses when DIRECT_URL alone points elsewhere", () => {
    // DIRECT_URL is what migrations use, so it is the more dangerous of the two.
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl()}"\nDIRECT_URL="${devUrl(PROD_HOST)}"\n`);

    const { code, output } = run();

    expect(code).toBe(1);
    expect(output).toContain("DIRECT_URL");
  });

  it("refuses when DEV_DB_HOST is missing, rather than assuming it is safe", () => {
    write(".env", `DATABASE_URL="${devUrl()}"\n`);

    const { code, output } = run();

    expect(code).toBe(1);
    expect(output).toContain("DEV_DB_HOST is not set");
  });

  it("refuses when there is no env file at all", () => {
    const { code, output } = run();

    expect(code).toBe(1);
    expect(output).toContain("No local env file found");
  });

  it("ignores comments and blank lines", () => {
    write(".env", `# a comment\n\nDEV_DB_HOST="${DEV_HOST}"\n\n# DATABASE_URL="${devUrl(PROD_HOST)}"\nDATABASE_URL="${devUrl()}"\n`);

    expect(run().code).toBe(0);
  });
});

describe("the deliberate override", () => {
  it("lets a deliberate override through, loudly", () => {
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl(PROD_HOST)}"\n`);

    const { code, output } = run({ ALLOW_NON_DEV_DB: "yes-i-mean-production" });

    expect(code).toBe(0);
    expect(output).toContain("WARNING");
  });

  it("does not accept a casual truthy value", () => {
    // `ALLOW_NON_DEV_DB=1` is the kind of thing someone tries when in a hurry.
    write(".env", `DEV_DB_HOST="${DEV_HOST}"\nDATABASE_URL="${devUrl(PROD_HOST)}"\n`);

    const { code, output } = run({ ALLOW_NON_DEV_DB: "1" });

    expect(code).toBe(1);
    expect(output).toContain("does nothing");
  });
});
