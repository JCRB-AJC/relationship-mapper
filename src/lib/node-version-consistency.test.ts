import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Every place that declares a Node version must agree.
 *
 * They did not, and nobody noticed: CI ran Node 22 while Vercel ran 24, so for
 * a while the test suite proved the code worked on a runtime the donors were
 * never served by. Nothing tied the two together, so there was nothing to
 * catch the drift.
 *
 * `.nvmrc` is now the single source of truth. CI reads it via
 * `node-version-file`, package.json's `engines.node` states the same major for
 * Vercel and npm, and this test fails if any of them diverge — including if
 * someone reintroduces a hardcoded `node-version:` in a workflow.
 *
 * Vercel's own project setting cannot be read from here. It is 24.x on both
 * the live and staging projects (checked 2026-11-30); `engines.node` is what
 * keeps it aligned, since Vercel honours it.
 */

const WORKFLOW_DIR = path.join(process.cwd(), ".github", "workflows");

function majorOf(value: string): string {
  const match = value.match(/(\d+)/);
  return match ? match[1] : value;
}

const nvmrc = readFileSync(path.join(process.cwd(), ".nvmrc"), "utf8").trim();

const packageJson = JSON.parse(
  readFileSync(path.join(process.cwd(), "package.json"), "utf8")
) as { engines?: { node?: string } };

const workflows = readdirSync(WORKFLOW_DIR)
  .filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"))
  .map((f) => ({ name: f, body: readFileSync(path.join(WORKFLOW_DIR, f), "utf8") }));

describe("Node version consistency", () => {
  it("declares a major version in .nvmrc", () => {
    expect(nvmrc).toMatch(/^\d+/);
  });

  it("states the same major in package.json engines", () => {
    const declared = packageJson.engines?.node;

    expect(declared, "package.json needs an engines.node field").toBeTruthy();
    expect(majorOf(declared!)).toBe(majorOf(nvmrc));
  });

  it("has no workflow pinning a Node version by hand", () => {
    // A hardcoded `node-version: "22"` is how the drift happened. Workflows
    // must read .nvmrc so there is one place to change.
    const offenders: string[] = [];

    for (const { name, body } of workflows) {
      for (const line of body.split("\n")) {
        if (/^\s*node-version:\s*\S/.test(line)) {
          offenders.push(`${name}: ${line.trim()}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it("points every Node setup step at .nvmrc", () => {
    // If a workflow sets up Node at all, it must say which version, or it
    // silently gets whatever the runner image ships.
    for (const { name, body } of workflows) {
      const setups = (body.match(/uses:\s*actions\/setup-node@/g) ?? []).length;
      const fileRefs = (body.match(/node-version-file:\s*"?\.nvmrc"?/g) ?? []).length;

      expect(fileRefs, `${name} has ${setups} setup-node steps but ${fileRefs} reading .nvmrc`).toBe(
        setups
      );
    }
  });
});
