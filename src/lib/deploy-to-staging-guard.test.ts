import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Tests the refusals in scripts/deploy-to-staging.mjs.
 *
 * That script deploys a branch to the staging site so staff can test it before
 * release. The failure that matters is staff testing the WRONG CODE and
 * approving it: staging builds from GitHub, not from this machine, so a branch
 * that is unpushed or has local commits would build something other than what
 * is in front of us. Both must stop the script.
 *
 * Run against throwaway git repositories. Every case here refuses before any
 * network call, so nothing is ever deployed by this test.
 *
 * The "cannot reach the live project" property is asserted by reading the
 * source rather than by running it — the only way to test it by running would
 * be to let it deploy.
 */

const SCRIPT = path.join(process.cwd(), "scripts", "deploy-to-staging.mjs");

const STAGING_PROJECT_ID = "prj_ftzuhl46qdMzg5BGXQQTenCyQ0Um";

let dir: string;
let remote: string;

function git(cwd: string, ...args: string[]) {
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  });
}

beforeEach(() => {
  const base = mkdtempSync(path.join(tmpdir(), "deploy-staging-"));
  remote = path.join(base, "remote.git");
  dir = path.join(base, "work");

  execFileSync("git", ["init", "--bare", "-b", "main", remote]);
  execFileSync("git", ["init", "-b", "main", dir]);

  writeFileSync(path.join(dir, "file.txt"), "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", "first");
  git(dir, "remote", "add", "origin", remote);
  git(dir, "push", "-u", "origin", "main");
});

afterEach(() => {
  rmSync(path.dirname(dir), { recursive: true, force: true });
});

/**
 * spawnSync blocks the thread, so vitest's per-test timeout cannot interrupt
 * it: a script that stalls hangs the whole job instead of failing it. That
 * happened on CI on 2026-12-02 — a 36-second job sat for 11 minutes.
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

function run(): { code: number; output: string } {
  const result = spawnSync("node", [SCRIPT], {
    cwd: dir,
    encoding: "utf8",
    timeout: SCRIPT_TIMEOUT_MS,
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

describe("deploy-to-staging refusals", () => {
  it("refuses on main, which staging already mirrors", () => {
    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("staging already mirrors");
  });

  it("refuses a branch that has never been pushed", () => {
    // Staging builds from GitHub. An unpushed branch has nothing to build, so
    // staff would be looking at whatever was there before.
    git(dir, "checkout", "-b", "work/unpushed");

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("has not been pushed yet");
    expect(output).toContain("git push -u origin work/unpushed");
  });

  it("refuses a branch with commits that are not on GitHub", () => {
    // The dangerous case: the branch exists remotely, so the deploy would
    // succeed — building the older code while we believe staff are testing the
    // newer. Staff then approve something that was never reviewed.
    git(dir, "checkout", "-b", "work/ahead");
    git(dir, "push", "-u", "origin", "work/ahead");

    writeFileSync(path.join(dir, "file.txt"), "two\n");
    git(dir, "add", ".");
    git(dir, "commit", "-m", "local only");

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("1 commit(s) not pushed");
  });

  it("refuses when several commits are unpushed, and says how many", () => {
    git(dir, "checkout", "-b", "work/ahead-more");
    git(dir, "push", "-u", "origin", "work/ahead-more");

    for (const n of ["two", "three", "four"]) {
      writeFileSync(path.join(dir, "file.txt"), `${n}\n`);
      git(dir, "add", ".");
      git(dir, "commit", "-m", n);
    }

    const { code, output } = run();

    expect(code).not.toBe(0);
    expect(output).toContain("3 commit(s) not pushed");
  });

  it("never names the live project as a deploy target", () => {
    // Asserted by reading the source: the only way to check this by running
    // the script would be to let it deploy somewhere.
    const source = readFileSync(SCRIPT, "utf8");

    // The staging project id is the only one used to build a request.
    expect(source).toContain(`project: STAGING_PROJECT_ID`);
    expect(source).toContain(`name: STAGING_PROJECT_NAME`);

    // The live project name appears only inside an error message, never as a
    // value assigned to a deploy field.
    const deployTargetLines = source
      .split("\n")
      .filter((line) => /\b(project|name):\s*\S/.test(line))
      .filter((line) => /LIVE_PROJECT/.test(line));

    expect(deployTargetLines).toEqual([]);
  });

  it("checks the deployment came back on the staging project", () => {
    const source = readFileSync(SCRIPT, "utf8");

    expect(source).toContain("created.projectId !== STAGING_PROJECT_ID");
    expect(source).toContain(STAGING_PROJECT_ID);
  });
});
