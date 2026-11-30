import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Guard test: every donation endpoint declares who may call it.
 *
 * Editing or deleting a donation is admin-only, because those writes rewrite
 * the financial record this app is becoming the system of record for. Logging
 * a new donation, updating seats and marking acknowledgment letters stay open
 * to staff, or a non-admin role could not do data entry at all.
 *
 * That split is a decision, not a detail, and it is invisible in a diff: a
 * one-word change to a guard quietly hands donation editing back to everyone,
 * and nothing about the app would look different afterwards. So the table
 * below is the decision, and this test holds the code to it.
 *
 * A new donation endpoint fails this test until it is listed here. That is
 * the point — classify it deliberately rather than inherit whatever guard was
 * copied from the file next door.
 */

/** Full route path + method -> the guard that endpoint must use. */
const EXPECTED: Record<string, string> = {
  // Reading donations: anyone who is not a connector or viewer.
  "src/app/api/fundraisers/[id]/donations/route.ts#GET": "requireNonConnector",
  "src/app/api/fundraisers/[id]/donations/[donationId]/route.ts#GET":
    "requireNonConnector",

  // Staff work: adding donations and keeping logistics current.
  "src/app/api/fundraisers/[id]/donations/route.ts#POST": "requireNonConnector",
  "src/app/api/fundraisers/[id]/donations/[donationId]/route.ts#PATCH":
    "requireNonConnector",
  "src/app/api/fundraisers/[id]/donations/[donationId]/cal/route.ts#PATCH":
    "requireNonConnector",
  "src/app/api/fundraisers/[id]/donations/[donationId]/seat-plan/route.ts#PATCH":
    "requireNonConnector",

  // Admin only: changing the money, the donor, or anything irreversible.
  "src/app/api/fundraisers/[id]/donations/[donationId]/route.ts#PUT":
    "requireAdmin",
  "src/app/api/fundraisers/[id]/donations/[donationId]/route.ts#DELETE":
    "requireAdmin",
  "src/app/api/fundraisers/[id]/donations/[donationId]/approve/route.ts#POST":
    "requireAdmin",
  "src/app/api/fundraisers/[id]/donations/[donationId]/sync-qb/route.ts#POST":
    "requireAdmin",

  // One donation's history, and which rows have any. Open to anyone who can
  // read donations: someone looking at a donation can already see its donor
  // and amount, so who changed them is nothing new. Both are read-only.
  "src/app/api/fundraisers/[id]/donations/[donationId]/history/route.ts#GET":
    "requireNonConnector",
  "src/app/api/fundraisers/[id]/donations/history-counts/route.ts#GET":
    "requireNonConnector",

  // The office-wide history (issue #76) stays admin-only: a download of every
  // donor and amount an office has touched is a different thing from the one
  // record in front of you. Restoring is a write, so it belongs here too.
  "src/app/api/audit/donations/route.ts#GET": "requireAdmin",
  "src/app/api/audit/donations/export/route.ts#GET": "requireAdmin",
  "src/app/api/audit/donations/[id]/restore/route.ts#POST": "requireAdmin",
};

function routeFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...routeFiles(full));
    else if (entry.name === "route.ts") out.push(full);
  }
  return out;
}

/** Maps "<route path>#METHOD" to the guard called in that handler. */
function guardsByEndpoint(): Record<string, string | null> {
  const found: Record<string, string | null> = {};

  for (const file of routeFiles(path.join(process.cwd(), "src/app/api"))) {
    const relative = path.relative(process.cwd(), file).replace(/\\/g, "/");
    if (!relative.includes("/donations/") && !relative.endsWith("/donations/route.ts")) continue;

    const source = fs.readFileSync(file, "utf8");

    // Split on handler declarations so each guard is attributed to its own
    // method — the file holding GET, PATCH, PUT and DELETE is the whole point.
    const parts = source.split(/export async function (GET|POST|PUT|PATCH|DELETE)\b/);
    for (let i = 1; i < parts.length; i += 2) {
      const method = parts[i];
      const guard = parts[i + 1].match(/require(?:Auth|NonConnector|NonViewer|Admin|SystemAdmin|MinimumRole)\b/);
      found[`${relative}#${method}`] = guard ? guard[0] : null;
    }
  }

  return found;
}

describe("donation endpoint permissions", () => {
  const actual = guardsByEndpoint();

  it("finds the donation endpoints at all", () => {
    // If the paths move, every assertion below would pass vacuously.
    expect(Object.keys(actual).length).toBeGreaterThanOrEqual(
      Object.keys(EXPECTED).length
    );
  });

  it("guards every donation endpoint as the table says", () => {
    const wrong = Object.entries(actual)
      .filter(([key, guard]) => EXPECTED[key] && guard !== EXPECTED[key])
      .map(([key, guard]) => `${key}: expected ${EXPECTED[key]}, found ${guard ?? "no guard"}`);

    expect(wrong).toEqual([]);
  });

  it("has no unclassified donation endpoint", () => {
    const unlisted = Object.keys(actual).filter((key) => !(key in EXPECTED));

    expect(unlisted).toEqual([]);
  });

  it("still has an admin guard on editing and deleting", () => {
    // Spelled out so the intent survives even if the table is edited.
    const edit = "src/app/api/fundraisers/[id]/donations/[donationId]/route.ts";

    expect(actual[`${edit}#PUT`]).toBe("requireAdmin");
    expect(actual[`${edit}#DELETE`]).toBe("requireAdmin");
  });
});
