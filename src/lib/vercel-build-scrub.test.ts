import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  chmodSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Tests the branch in scripts/vercel-build.sh that decides whether a deploy
 * deletes the integration credentials its database inherited from production.
 *
 * Worth testing as a script rather than by reading it, because the decision is
 * which side of a DELETE the build lands on:
 *
 *   - the live project must never scrub (it would disconnect real integrations)
 *   - a staging deploy with STAGING_DB_HOST set must scrub
 *   - a staging deploy without it must skip, loudly, and still build
 *
 * `npx` and `node` are stubbed on PATH, so nothing here runs Prisma, Next or
 * the real scrub script, and no database is touched. The stubs record what the
 * build script tried to invoke.
 */

const SCRIPT = path.join(process.cwd(), "scripts", "vercel-build.sh");

let dir: string;
let log: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "vercel-build-"));
  log = path.join(dir, "invocations");

  // The script calls `bash "$(dirname "$0")/..."` for its siblings, so the
  // stub tree has to mirror the real layout.
  mkdirSync(path.join(dir, "scripts"), { recursive: true });

  for (const name of ["npx", "node"]) {
    const stub = path.join(dir, name);
    writeFileSync(
      stub,
      `#!/bin/bash\necho "${name} $*" >> "${log}"\nexit 0\n`
    );
    chmodSync(stub, 0o755);
  }

  // Stand in for migrate-deploy.sh, which has its own test.
  const migrate = path.join(dir, "scripts", "migrate-deploy.sh");
  writeFileSync(migrate, `#!/bin/bash\necho "migrate-deploy" >> "${log}"\nexit 0\n`);
  chmodSync(migrate, 0o755);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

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

function run(env: Record<string, string>): { code: number; output: string } {
  // Copy the script into the stub tree so its sibling lookups resolve there.
  const local = path.join(dir, "scripts", "vercel-build.sh");
  writeFileSync(local, readFileSync(SCRIPT, "utf8"));
  chmodSync(local, 0o755);

  const result = spawnSync("bash", [local], {
    timeout: SCRIPT_TIMEOUT_MS,
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      VERCEL_ENV: "",
      NEXT_PUBLIC_ENVIRONMENT_NAME: "",
      STAGING_DB_HOST: "",
      ...env,
    },
  });

  if (result.error) {
    throw new Error(
      `the build script did not complete (${result.error.message}) — this is a ` +
        "hang or a spawn failure, not a build outcome"
    );
  }

  return {
    code: result.status ?? -1,
    output: (result.stdout ?? "") + (result.stderr ?? ""),
  };
}

function invoked(): string {
  try {
    return readFileSync(log, "utf8");
  } catch {
    return "";
  }
}

describe("vercel-build.sh credential scrub", () => {
  it("never scrubs on the live project", () => {
    // The live project has no NEXT_PUBLIC_ENVIRONMENT_NAME. Scrubbing here
    // would disconnect the real Zeffy and QuickBooks integrations.
    const { code } = run({ VERCEL_ENV: "production" });

    expect(code).toBe(0);
    expect(invoked()).toContain("migrate-deploy");
    expect(invoked()).not.toContain("scrub-staging-tokens");
  });

  it("scrubs on a staging deploy when the host is set", () => {
    const { code, output } = run({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_ENVIRONMENT_NAME: "Staging",
      STAGING_DB_HOST: "ep-staging-00000000.c-4.us-east-1.aws.neon.tech",
    });

    expect(code).toBe(0);
    expect(output).toContain("removing cloned integration credentials");
    expect(invoked()).toContain("scrub-staging-tokens.mjs");
  });

  it("runs the scrub after migrations, not before", () => {
    // Migrations wake the database up; the scrub would otherwise be the call
    // that absorbs a cold-start connection failure.
    run({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_ENVIRONMENT_NAME: "Staging",
      STAGING_DB_HOST: "ep-staging-00000000.c-4.us-east-1.aws.neon.tech",
    });

    const calls = invoked();
    expect(calls.indexOf("migrate-deploy")).toBeLessThan(
      calls.indexOf("scrub-staging-tokens.mjs")
    );
  });

  it("skips the scrub, loudly, when the host is not set", () => {
    const { code, output } = run({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_ENVIRONMENT_NAME: "Staging",
    });

    expect(code).toBe(0);
    expect(output).toContain("SKIPPING the credential scrub");
    expect(output).toContain("STAGING_DB_HOST is not set");
    expect(invoked()).not.toContain("scrub-staging-tokens");
  });

  it("still builds when the scrub is skipped", () => {
    run({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_ENVIRONMENT_NAME: "Staging",
    });

    expect(invoked()).toContain("next build");
  });

  it("does not scrub or migrate on a preview deploy", () => {
    const { code } = run({ VERCEL_ENV: "preview" });

    expect(code).toBe(0);
    expect(invoked()).not.toContain("migrate-deploy");
    expect(invoked()).not.toContain("scrub-staging-tokens");
    expect(invoked()).toContain("next build");
  });

  it("generates the Prisma client before anything that connects", () => {
    // The scrub is a Node script that imports @prisma/client.
    run({
      VERCEL_ENV: "production",
      NEXT_PUBLIC_ENVIRONMENT_NAME: "Staging",
      STAGING_DB_HOST: "ep-staging-00000000.c-4.us-east-1.aws.neon.tech",
    });

    const calls = invoked();
    expect(calls.indexOf("prisma generate")).toBeLessThan(
      calls.indexOf("scrub-staging-tokens.mjs")
    );
  });
});
