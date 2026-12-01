import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Guard test: anything that reads a stored integration credential must first
 * ask whether this copy of the app is allowed to use one.
 *
 * The Neon `staging` and `dev` branches are clones of production, so they hold
 * production's real OAuth tokens and API keys, and the staging site is public.
 * `src/lib/integration-credentials.ts` is what stops a copy acting on them.
 * That only holds if every read goes through it — a new integration added
 * later would otherwise reintroduce the hole, and would look like working code
 * while doing it.
 *
 * So a file that reads from `integrationToken` must reference
 * liveIntegrationsAllowed, or appear in ALLOWED below with a reason.
 *
 * Writes are deliberately not covered. Storing a credential is how an
 * integration gets connected in the first place, and the disconnect routes
 * delete rows, which is always safe.
 *
 * Known limit: this works per file, not per statement, same as
 * donation-audit-coverage. It catches a new file that reads credentials
 * ungated, which is the realistic mistake. It would not catch a second,
 * ungated read added to a file that already calls the gate elsewhere.
 */

const ROOTS = ["src/app", "src/lib"];

const CREDENTIAL_READ =
  /\b(?:prisma|tx)\.integrationToken\.(findUnique|findFirst|findMany|count|aggregate|groupBy)\b/;

const GATE = /\bliveIntegrationsAllowed\b/;

/** Files that read integration credentials without the gate, and why. */
const ALLOWED: Record<string, string> = {};

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function filesReadingCredentials(): string[] {
  const found: string[] = [];
  for (const root of ROOTS) {
    for (const file of sourceFiles(path.join(process.cwd(), root))) {
      const relative = path.relative(process.cwd(), file);
      const source = fs.readFileSync(file, "utf8");
      if (CREDENTIAL_READ.test(source)) found.push(relative);
    }
  }
  return found.sort();
}

describe("integration credential gate coverage", () => {
  const readers = filesReadingCredentials();

  it("finds the files that read integration credentials", () => {
    // Without this the whole guard passes vacuously if the pattern above ever
    // stops matching — a check that reports success while measuring nothing.
    expect(readers.length).toBeGreaterThanOrEqual(6);
  });

  it("gates every one of them", () => {
    const ungated = readers.filter((relative) => {
      if (relative in ALLOWED) return false;
      const source = fs.readFileSync(path.join(process.cwd(), relative), "utf8");
      return !GATE.test(source);
    });

    expect(
      ungated,
      "These files read a stored integration credential without calling " +
        "liveIntegrationsAllowed() first. On staging — a public URL whose " +
        "database is a clone of production — that would use the real Zeffy, " +
        "QuickBooks, Stripe or Constant Contact account. Add the check, or " +
        "add the file to ALLOWED with a reason."
    ).toEqual([]);
  });

  it("has no stale ALLOWED entries", () => {
    const stale = Object.keys(ALLOWED).filter((f) => !readers.includes(f));

    expect(stale, "ALLOWED names files that no longer read credentials").toEqual(
      []
    );
  });
});
