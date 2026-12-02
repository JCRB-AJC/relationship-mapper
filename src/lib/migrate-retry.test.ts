import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Tests scripts/migrate-deploy.sh, the wrapper that retries
 * `prisma migrate deploy` when the database could not be reached.
 *
 * A production build failed on 2026-11-30 with P1001 exactly five seconds
 * after connecting — Prisma's connect timeout expiring while Neon's unpooled
 * endpoint cold-started. The identical build passed on retry.
 *
 * Run as a subprocess with a stubbed `npx` on PATH rather than by unit-testing
 * a helper, because what matters is the script's exit code and how many times
 * it actually invokes Prisma. The important assertion is the negative one:
 * a migration that fails on its own SQL must NOT be retried, or a broken
 * migration would be attempted three times against the live database.
 */

const SCRIPT = path.join(process.cwd(), "scripts", "migrate-deploy.sh");

const UNREACHABLE = `Error: P1001: Can't reach database server at \`ep-live-11111111.c-4.us-east-1.aws.neon.tech\`:\`5432\``;
const CONNECTION_CLOSED = "Error: P1017: Server has closed the connection.";
const BROKEN_MIGRATION =
  'Error: A migration failed to apply. ERROR: column "nope" does not exist';

let dir: string;
let counter: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "migrate-retry-"));
  counter = path.join(dir, "count");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Writes a fake `npx` that fails `failTimes` times with `failOutput`, then
 * succeeds. Placed first on PATH so the script under test finds it instead of
 * the real one.
 */
function stubNpx(failTimes: number, failOutput: string) {
  const npx = path.join(dir, "npx");
  writeFileSync(
    npx,
    `#!/bin/bash
n=$(( $(cat "${counter}" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "${counter}"
if [ "$n" -le ${failTimes} ]; then
  cat <<'PRISMA_OUTPUT'
${failOutput}
PRISMA_OUTPUT
  exit 1
fi
echo "All migrations have been successfully applied."
exit 0
`
  );
  chmodSync(npx, 0o755);
}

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
 *
 * Generous relative to what this needs: the retry delay is stubbed to 0 and npx
 * is a shell stub, so a real run is near-instant.
 */
// Above the spawn timeout below, so when a script stalls the thrown error is
// what gets reported rather than a generic vitest timeout.
vi.setConfig({ testTimeout: 25_000 });

const SCRIPT_TIMEOUT_MS = 15_000;

function run(): { code: number; output: string; calls: number } {
  const result = spawnSync("bash", [SCRIPT], {
    cwd: dir,
    encoding: "utf8",
    timeout: SCRIPT_TIMEOUT_MS,
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      MIGRATE_RETRY_DELAY: "0",
      MIGRATE_RETRY_ATTEMPTS: "3",
    },
  });

  if (result.error) {
    throw new Error(
      `migrate-deploy.sh did not complete (${result.error.message}) — this is a ` +
        "hang or a spawn failure, not a migration outcome"
    );
  }

  let calls = 0;
  try {
    calls = Number(readFileSync(counter, "utf8").trim());
  } catch {
    calls = 0;
  }

  return {
    code: result.status ?? -1,
    output: (result.stdout ?? "") + (result.stderr ?? ""),
    calls,
  };
}

describe("migrate-deploy", () => {
  it("runs the migration once and stops when it succeeds", () => {
    stubNpx(0, UNREACHABLE);

    const { code, calls, output } = run();

    expect(code).toBe(0);
    expect(calls).toBe(1);
    expect(output).toContain("All migrations have been successfully applied.");
  });

  it("retries a cold database and succeeds without failing the build", () => {
    stubNpx(2, UNREACHABLE);

    const { code, calls, output } = run();

    expect(code).toBe(0);
    expect(calls).toBe(3);
    expect(output).toContain("retrying in 0s");
  });

  it("treats a closed connection as retryable too", () => {
    stubNpx(1, CONNECTION_CLOSED);

    const { code, calls } = run();

    expect(code).toBe(0);
    expect(calls).toBe(2);
  });

  it("gives up after the attempt limit rather than retrying forever", () => {
    stubNpx(99, UNREACHABLE);

    const { code, calls, output } = run();

    expect(code).not.toBe(0);
    expect(calls).toBe(3);
    expect(output).toContain("still unreachable after 3 attempts");
  });

  it("does NOT retry a migration that failed on its own SQL", () => {
    // The dangerous case. A broken migration is not a flake: retrying it
    // attempts the same change against the live database twice more and
    // buries the real error further up the build log.
    stubNpx(99, BROKEN_MIGRATION);

    const { code, calls, output } = run();

    expect(code).not.toBe(0);
    expect(calls).toBe(1);
    expect(output).toContain("retrying cannot fix");
  });

  it("still surfaces Prisma's own output when it fails", () => {
    // Whoever reads the failed build needs the real error, not just our
    // summary line.
    stubNpx(99, BROKEN_MIGRATION);

    const { output } = run();

    expect(output).toContain('column "nope" does not exist');
  });
});
