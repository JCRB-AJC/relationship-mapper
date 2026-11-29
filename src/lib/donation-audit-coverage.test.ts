import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Guard test: anything that writes a donation must also record the change.
 *
 * Donation history cannot be backfilled. Once Network for Good is retired
 * this app is the only place donation details live, so a write path that
 * forgets to record is a permanent hole in the record — and it would look
 * exactly like working code.
 *
 * A file that creates, updates or deletes a donation must therefore call
 * recordDonationChange, or appear in ALLOWED below with a reason.
 *
 * Known limit: this works per file, not per statement. It catches a new file
 * that writes donations without recording them, which is the realistic
 * mistake. It would not catch a second, unaudited write added to a file that
 * already records elsewhere — so review still matters inside these files.
 */

const ROOTS = ["src/app/api", "src/lib", "scripts"];

const DONATION_WRITE =
  /\b(?:prisma|tx)\.donation\.(create|update|delete|upsert|createMany|updateMany|deleteMany)\b/;

/** Files that write donations without recording a change, and why. */
const ALLOWED: Record<string, string> = {
  "src/lib/quickbooks.ts":
    "Writes only qbSyncStatus/qbReceiptId bookkeeping after a sync. Issue #76 scopes the log to changes in the donation record itself, not sync plumbing; the QB state at the time is captured on every entry instead.",
};

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

function filesWritingDonations(): string[] {
  const found: string[] = [];
  for (const root of ROOTS) {
    for (const file of sourceFiles(path.join(process.cwd(), root))) {
      const relative = path.relative(process.cwd(), file);
      const source = fs.readFileSync(file, "utf8");
      if (DONATION_WRITE.test(source)) found.push(relative);
    }
  }
  return found.sort();
}

describe("every donation write is recorded in the audit log", () => {
  const writers = filesWritingDonations();

  it("finds the donation write paths at all (the scan still works)", () => {
    // If a refactor moved these, the guard below would pass vacuously.
    expect(writers.length).toBeGreaterThanOrEqual(5);
  });

  it("has no file writing donations without recording the change", () => {
    const unrecorded = writers.filter((file) => {
      if (file in ALLOWED) return false;
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      return !/recordDonationChange/.test(source);
    });

    expect(unrecorded).toEqual([]);
  });

  it("keeps the allowlist honest — every entry still writes donations", () => {
    const stale = Object.keys(ALLOWED).filter((file) => !writers.includes(file));

    expect(stale).toEqual([]);
  });
});
