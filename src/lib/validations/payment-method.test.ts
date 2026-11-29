import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { createDonationSchema, editDonationSchema } from "./donation";

/**
 * Guard test: the donation validator must accept every payment method the
 * app itself writes, and every method the edit form offers.
 *
 * It did not. The Zeffy integration has written `paymentMethod: "zeffy"`
 * since PR #3, but the enum never listed it, so editing a Zeffy donation
 * failed validation — for months, silently, until someone tried. Nothing
 * connected the code that writes the value to the schema that accepts it.
 *
 * The same shape of mistake is easy to repeat with the next payment
 * integration, so it is checked here instead of remembered.
 */

const SRC = path.join(process.cwd(), "src");
const MODAL = path.join(
  process.cwd(),
  "src/components/fundraisers/EditDonationModal.tsx"
);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "generated") continue;
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Payment methods written as literals anywhere in the app. */
function writtenMethods(): string[] {
  const found = new Set<string>();
  const pattern = /paymentMethod:\s*"([a-z_]+)"/g;

  for (const file of sourceFiles(SRC)) {
    const source = fs.readFileSync(file, "utf8");
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source))) found.add(match[1]);
  }

  return [...found].sort();
}

/** Payment methods the edit form lets someone choose. */
function offeredMethods(): string[] {
  const source = fs.readFileSync(MODAL, "utf8");
  const line = source.match(/const PAYMENT_METHODS = \[([^\]]*)\]/);
  if (!line) return [];
  return [...line[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
}

function accepts(method: string): boolean {
  return (
    createDonationSchema.safeParse({
      amount: 1000,
      paymentMethod: method,
    }).success &&
    editDonationSchema.safeParse({ paymentMethod: method }).success
  );
}

describe("payment methods the app writes are valid", () => {
  it("finds the written methods at all", () => {
    // Guards against a refactor making the scan silently pass.
    expect(writtenMethods().length).toBeGreaterThanOrEqual(3);
  });

  it("accepts every payment method written anywhere in the app", () => {
    const rejected = writtenMethods().filter((m) => !accepts(m));

    expect(rejected).toEqual([]);
  });

  it("accepts every payment method the edit form offers", () => {
    const rejected = offeredMethods().filter((m) => !accepts(m));

    expect(rejected).toEqual([]);
  });

  it("offers every method the app writes, so an edit form never shows the wrong one", () => {
    // A stored value missing from the dropdown renders as the first option,
    // which is how a Zeffy donation appeared to be "cash".
    const offered = new Set(offeredMethods());
    const missing = writtenMethods().filter((m) => !offered.has(m));

    expect(missing).toEqual([]);
  });
});
