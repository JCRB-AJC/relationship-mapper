import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Guard test: every API handler that takes a record id from the request body
 * must check which office that record belongs to.
 *
 * This exists because the gap it checks for survived three manual audits. A
 * handler can look protected — it calls requireOfficeAccess on the id in the
 * URL — while still writing a peopleId or partnerId straight from the body
 * without checking whose it is. Reviewing by eye kept passing those, because
 * the file plainly had an office check in it.
 *
 * So the rule is enforced here instead: a handler reading `data.somethingId`
 * either runs it through requireOfficeAccessAll, or appears in ALLOWED below
 * with a reason. Adding a route that takes an id in its body and forgetting
 * the check now fails the test suite.
 */

const API_DIR = path.join(process.cwd(), "src/app/api");

/**
 * Handlers that establish ownership some other way. Each entry is a claim that
 * has been checked by hand; if you add one, say exactly what protects it.
 */
const ALLOWED: Record<string, string> = {
  "connect [POST]":
    "Public connector-token route. Confirms the posted partnerRoleId belongs to the token holder's own office via partner.officeId.",
  "donate/[slug] [POST]":
    "Public donation route with no session. Confirms sponsorshipLevelId belongs to the fundraiser in the URL.",
  "events/[id]/invites/from-tag [POST]":
    "tagId is only used as a filter alongside office-scoped person/partner queries, and the event itself is now scoped.",
  "events/[id]/seating/copy-layout [POST]":
    "sourceEventId is rejected unless its officeId matches the current event, which is itself office-scoped.",
  "people/merge [POST]":
    "Both keeperId and duplicateId are looked up with the session officeId in the where clause.",
  "tags [POST]": "officeId is only honoured for SYSTEM_ADMIN.",
  "tags/[id] [PUT]": "officeId is only honoured for SYSTEM_ADMIN.",
  "users [POST]":
    "officeId is forced to the session office for OFFICE_ADMIN; only SYSTEM_ADMIN may choose one.",
  "users/[id] [PUT]":
    "An OFFICE_ADMIN may only set officeId to their own office, and the target user's office is checked first.",
  "zeffy/resolve-duplicate [POST]":
    "existingPersonId is looked up with the session officeId in the where clause.",
};

/** Fields naming a global lookup table, which has no owning office. */
const GLOBAL_LOOKUPS = new Set([
  "relationshipTypeIds",
  "communicationMethodId",
  "organizationTypeId",
]);

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...routeFiles(full));
    else if (entry.name === "route.ts") out.push(full);
  }
  return out;
}

function bodyIdRefs(handlerSource: string): string[] {
  const refs = new Set<string>();

  const direct = /\b(?:data|body|validation\.data|parsed\.data)\.([a-zA-Z]+Ids?)\b/g;
  let m: RegExpExecArray | null;
  while ((m = direct.exec(handlerSource))) refs.add(m[1]);

  const destructured = handlerSource.match(
    /const \{([^}]*)\} = (?:validation\.data|body|parsed\.data)/
  );
  if (destructured) {
    for (const part of destructured[1].split(",")) {
      const name = part.trim().split(/[:=]/)[0].trim();
      if (/Ids?$/.test(name)) refs.add(name);
    }
  }

  return [...refs].filter((r) => !GLOBAL_LOOKUPS.has(r));
}

describe("office scoping of ids taken from request bodies", () => {
  const unguarded: string[] = [];

  for (const file of routeFiles(API_DIR)) {
    const source = fs.readFileSync(file, "utf8");
    const label = file
      .slice(file.indexOf("src/app/api/") + "src/app/api/".length)
      .replace("/route.ts", "");

    for (const block of source.split(/^export async function /m).slice(1)) {
      const method = block.match(/^([A-Z]+)/)?.[1];
      if (!method) continue;

      const refs = bodyIdRefs(block);
      if (refs.length === 0) continue;

      const key = `${label} [${method}]`;
      if (key in ALLOWED) continue;
      if (/requireOfficeAccessAll/.test(block)) continue;

      unguarded.push(`${key} — takes ${refs.join(", ")} from the body`);
    }
  }

  it("has no handler writing a body-supplied id without an office check", () => {
    expect(unguarded).toEqual([]);
  });

  it("keeps the allowlist honest — every entry still exists and still needs listing", () => {
    const seen = new Set<string>();

    for (const file of routeFiles(API_DIR)) {
      const source = fs.readFileSync(file, "utf8");
      const label = file
        .slice(file.indexOf("src/app/api/") + "src/app/api/".length)
        .replace("/route.ts", "");

      for (const block of source.split(/^export async function /m).slice(1)) {
        const method = block.match(/^([A-Z]+)/)?.[1];
        if (!method) continue;
        if (bodyIdRefs(block).length === 0) continue;
        seen.add(`${label} [${method}]`);
      }
    }

    // An allowlist entry for a handler that no longer takes ids from its body
    // is stale, and would hide a future regression on that route.
    const stale = Object.keys(ALLOWED).filter((key) => !seen.has(key));
    expect(stale).toEqual([]);
  });
});
