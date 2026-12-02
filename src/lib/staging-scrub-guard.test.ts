import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Tests the guard in scripts/scrub-staging-tokens.mjs.
 *
 * That script deletes every row from integration_token. Pointed at the wrong
 * database it would disconnect production's live integrations. So the only
 * behaviour worth testing is the refusal: given anything it cannot positively
 * identify as the staging branch, it must stop before connecting.
 *
 * Run as a subprocess against fixture env files. Every case here fails the
 * guard, so none of them ever opens a database connection — which is also why
 * the success path is not tested here: it needs a real staging database, and
 * a mocked one would prove nothing about the guard.
 */

const SCRIPT = path.join(process.cwd(), "scripts", "scrub-staging-tokens.mjs");

const STAGING_HOST = "ep-staging-00000000.c-4.us-east-1.aws.neon.tech";
const PROD_HOST = "ep-live-11111111.c-4.us-east-1.aws.neon.tech";
const DEV_HOST = "ep-dev-22222222.c-4.us-east-1.aws.neon.tech";

const urlFor = (host: string) => `postgresql://u:p@${host}/neondb?sslmode=require`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "staging-scrub-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(file: string, contents: string) {
  writeFileSync(path.join(dir, file), contents);
}

/**
 * `checkOnly` stops the script once identification has passed, instead of
 * letting it go on to open a connection. The cases that assert a *correct*
 * connection string gets past the guard used to do the latter, against a fake
 * Neon hostname, so they waited on DNS and failed intermittently at the 5s
 * timeout. Nothing here touches the network now.
 */
/**
 * spawnSync blocks the thread, so vitest's per-test timeout cannot interrupt
 * it: a stalled script hangs the job rather than failing it.
 *
 * `result.error` is surfaced rather than folded into the exit code because on a
 * timeout `status` is null, so `status ?? -1` reads as an ordinary non-zero
 * exit. In practice the assertions on `output` do notice — checked by stalling
 * a script with the timeout in place but this throw removed, and the cases
 * still failed. What they report, though, is a confusing content mismatch that
 * sends you looking at the wrong thing. This says plainly that the script never
 * finished.
 */
// Above the spawn timeout below, so when a script stalls the thrown error is
// what gets reported rather than a generic vitest timeout.
vi.setConfig({ testTimeout: 25_000 });

const SCRIPT_TIMEOUT_MS = 15_000;

function run(
  extraEnv: Record<string, string> = {},
  checkOnly = false
): { code: number; output: string } {
  const result = spawnSync("node", checkOnly ? [SCRIPT, "--check-only"] : [SCRIPT], {
    timeout: SCRIPT_TIMEOUT_MS,
    cwd: dir,
    encoding: "utf8",
    // Strip inherited values so the fixture files are the only source.
    env: {
      ...process.env,
      STAGING_DATABASE_URL: "",
      STAGING_DB_HOST: "",
      DATABASE_URL: "",
      VERCEL: "",
      ...extraEnv,
    },
  });

  if (result.error) {
    throw new Error(
      `the script did not complete (${result.error.message}) — this is a hang ` +
        "or a spawn failure, not a refusal"
    );
  }

  return {
    code: result.status ?? -1,
    output: (result.stdout ?? "") + (result.stderr ?? ""),
  };
}

describe("scrub-staging-tokens guard", () => {
  it("refuses when STAGING_DATABASE_URL is missing", () => {
    write(".env", `STAGING_DB_HOST="${STAGING_HOST}"\n`);

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("STAGING_DATABASE_URL is not set");
  });

  it("refuses when STAGING_DB_HOST is missing, rather than trusting the URL", () => {
    // Without an expected host there is nothing to compare against. Running
    // anyway would delete from whatever the URL happened to name.
    write(".env", `STAGING_DATABASE_URL="${urlFor(STAGING_HOST)}"\n`);

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("STAGING_DB_HOST is not set");
  });

  it("refuses the production database", () => {
    write(
      ".env",
      `STAGING_DB_HOST="${STAGING_HOST}"\nSTAGING_DATABASE_URL="${urlFor(PROD_HOST)}"\n`
    );

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("does not point at the staging branch");
    expect(output).toContain("ep-live-11111111");
  });

  it("refuses the dev branch", () => {
    write(
      ".env",
      `STAGING_DB_HOST="${STAGING_HOST}"\nSTAGING_DATABASE_URL="${urlFor(DEV_HOST)}"\n`
    );

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("does not point at the staging branch");
  });

  it("refuses a malformed URL instead of treating it as a mismatch", () => {
    write(
      ".env",
      `STAGING_DB_HOST="${STAGING_HOST}"\nSTAGING_DATABASE_URL="not-a-url"\n`
    );

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("not a valid URL");
  });

  describe("inside a Vercel build", () => {
    // The scrub now runs on every staging deploy, where there are no env files
    // and the project's own DATABASE_URL is the staging branch. The positive
    // host check is what keeps that from ever touching the live project.

    it("ignores DATABASE_URL when not in a Vercel build", () => {
      // The fallback must not fire on a laptop, where DATABASE_URL points at
      // the Neon dev branch — a clone of production holding real donor data.
      const { code, output } = run({ DATABASE_URL: urlFor(STAGING_HOST) });

      expect(code).not.toBe(0);
      expect(output).toContain("STAGING_DATABASE_URL is not set");
    });

    it("refuses the production database even in a Vercel build", () => {
      // What this really proves: the live project cannot be scrubbed. It has
      // no STAGING_DB_HOST, and if one were ever set wrongly the hosts would
      // still have to match.
      write(".env", "");

      const { code, output } = run({
        VERCEL: "1",
        DATABASE_URL: urlFor(PROD_HOST),
        STAGING_DB_HOST: STAGING_HOST,
      });

      expect(code).not.toBe(0);
      expect(output).toContain("does not point at the staging branch");
      expect(output).toContain("ep-live-11111111");
      // Named by where the value came from. Saying STAGING_DATABASE_URL here
      // would send whoever reads the build log after a variable that is not
      // set on the project.
      expect(output).toContain("DATABASE_URL does not point");
      expect(output).not.toContain("STAGING_DATABASE_URL does not point");
    });

    it("still requires STAGING_DB_HOST in a Vercel build", () => {
      const { code, output } = run({
        VERCEL: "1",
        DATABASE_URL: urlFor(STAGING_HOST),
      });

      expect(code).not.toBe(0);
      expect(output).toContain("STAGING_DB_HOST is not set on this Vercel project");
      expect(output).toContain("vercel env add STAGING_DB_HOST");
    });

    it("gets past identification when DATABASE_URL is the staging branch", () => {
      const { code, output } = run(
        {
          VERCEL: "1",
          DATABASE_URL: urlFor(STAGING_HOST),
          STAGING_DB_HOST: STAGING_HOST,
        },
        true
      );

      expect(code).toBe(0);
      expect(output).toContain("Identified: " + STAGING_HOST.split(".")[0]);
      expect(output).toContain("from DATABASE_URL");
      expect(output).not.toContain("does not point at the staging branch");
    });
  });

  it("treats the pooled and direct hosts as the same endpoint", () => {
    // Neon gives a pooled host (…-pooler.…) and a direct one. They are the
    // same branch, so a pooled URL against a direct STAGING_DB_HOST must not
    // be read as pointing somewhere else.
    const pooled = urlFor(STAGING_HOST.replace(/^([^.]*)\./, "$1-pooler."));
    write(".env", `STAGING_DB_HOST="${STAGING_HOST}"\nSTAGING_DATABASE_URL="${pooled}"\n`);

    const { code, output } = run({}, true);

    expect(code).toBe(0);
    expect(output).toContain("Identified: " + STAGING_HOST.split(".")[0]);
    expect(output).not.toContain("does not point at the staging branch");
  });
});
