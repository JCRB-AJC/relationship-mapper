// Puts the current branch on the staging site so staff can test it before it
// reaches production.
//
// Why this exists: the staging project deploys from `main`, which IS
// production, so staging normally runs code that is already live. That makes it
// a safe sandbox but useless as a pre-release gate. This script builds a chosen
// branch onto staging's own production URL instead, leaving the live site
// completely alone.
//
//   npm run deploy:staging            — put the current branch on staging
//   npm run deploy:staging -- --main  — put staging back to mirroring live
//
// It goes through Vercel's Git integration rather than uploading from this
// machine, so staging builds exactly what is pushed to GitHub — the same source
// a production build would use. The branch therefore has to be pushed first.
//
// Two things this deliberately does NOT do:
//
//   - touch the live project. The staging project id is hardcoded below and the
//     response is checked against it. There is no code path that can target
//     `relationship-mapper`.
//   - merge anything. Staff approving on staging is not a release; the normal
//     PR flow still applies afterwards.
//
// The staging build applies migrations to the STAGING database (it is a
// production deployment of that project), so a schema change gets tested too.
// That is one-way: if the migration is later rewritten, reset the staging
// branch from parent to clear the old shape.

import { execSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const TEAM_ID = "team_oYXAXQXKUDk1Nz9LJU0DNrNw";
const STAGING_PROJECT_ID = "prj_ftzuhl46qdMzg5BGXQQTenCyQ0Um";
const STAGING_PROJECT_NAME = "relationship-mapper-staging";
const LIVE_PROJECT_NAME = "relationship-mapper";
const REPO_ID = 1161887339;
const STAGING_URL = "https://relationship-mapper-staging-jcrb-ajc.vercel.app";

/** Keeps the banner on one line. */
const MAX_LABEL = 28;

function sh(command) {
  // stderr is captured rather than inherited: the Vercel CLI plugin writes a
  // hint line there on every call, which otherwise scatters itself through the
  // progress output. On failure it is re-attached to the thrown error below.
  return execSync(command, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function fail(...lines) {
  for (const line of lines) console.error(line);
  process.exit(1);
}

const scratch = mkdtempSync(path.join(tmpdir(), "staging-deploy-"));

function api(endpoint, method, body) {
  const args = ["vercel", "api", `"${endpoint}"`, "--method", method];
  let file;
  if (body) {
    file = path.join(scratch, `body-${Date.now()}.json`);
    writeFileSync(file, JSON.stringify(body));
    args.push("--input", file);
  }
  try {
    return JSON.parse(sh(args.join(" ")));
  } catch (error) {
    // Without this the only thing printed is "Command failed", with Vercel's
    // actual explanation swallowed by the captured stderr above.
    const detail = (error.stderr || error.stdout || error.message)
      .toString()
      .replace(/<claude-code-hint[^>]*\/>/g, "")
      .trim();
    fail(`Vercel API call failed (${method} ${endpoint.split("?")[0]}):`, "", detail.slice(0, 800));
  } finally {
    if (file) unlinkSync(file);
  }
}

const restoreMain = process.argv.includes("--main");

// --- Work out what to deploy -------------------------------------------------

let ref;
let label;

if (restoreMain) {
  ref = "main";
  label = null;
} else {
  ref = sh("git rev-parse --abbrev-ref HEAD");

  if (ref === "main") {
    fail(
      "You are on `main`, which staging already mirrors.",
      "",
      "Nothing to put on staging — the staging site is always running main",
      "unless a branch has been pushed onto it. Switch to the branch you want",
      "staff to test, or run with --main to put staging back to mirroring live."
    );
  }

  // Vercel builds from GitHub, so what is on this machine is irrelevant unless
  // it has been pushed. Checking saves a confusing "staff tested the wrong
  // code" conversation.
  let upstream;
  try {
    upstream = sh(`git rev-parse --abbrev-ref ${ref}@{upstream}`);
  } catch {
    fail(
      `Branch \`${ref}\` has not been pushed yet.`,
      "",
      "Staging builds from GitHub, not from this machine, so there would be",
      "nothing for it to build. Push the branch first:",
      "",
      `  git push -u origin ${ref}`
    );
  }

  const ahead = sh(`git rev-list --count ${upstream}..${ref}`);
  if (ahead !== "0") {
    fail(
      `Branch \`${ref}\` has ${ahead} commit(s) not pushed to GitHub.`,
      "",
      "Staging would build the older pushed version and staff would test the",
      "wrong code. Push first:",
      "",
      "  git push"
    );
  }

  label = ref.replace(/^work\//, "").slice(0, MAX_LABEL);
}

// --- Deploy ------------------------------------------------------------------

const body = {
  name: STAGING_PROJECT_NAME,
  project: STAGING_PROJECT_ID,
  target: "production",
  gitSource: { type: "github", repoId: REPO_ID, ref },
};

if (label) {
  // Doubles as the banner text, so staff can see which version they are on and
  // a bug report is attributable. Still non-empty, so the credential gate in
  // src/lib/integration-credentials.ts stays shut.
  body.build = { env: { NEXT_PUBLIC_ENVIRONMENT_NAME: `Staging · ${label}` } };
}

console.log(
  restoreMain
    ? "Putting staging back to mirroring live (main)…"
    : `Putting \`${ref}\` on staging for staff testing…`
);
console.log(`  project: ${STAGING_PROJECT_NAME}  (the live site is not touched)`);
if (label) console.log(`  banner:  STAGING · ${label.toUpperCase()}`);

const created = api(
  `/v13/deployments?teamId=${TEAM_ID}&skipAutoDetectionConfirmation=1`,
  "POST",
  body
);

// Belt and braces: the project id is hardcoded above, but confirm what came
// back is the staging project and not, somehow, the live one.
if (created.projectId && created.projectId !== STAGING_PROJECT_ID) {
  fail(
    "STOP — that deployment did not go to the staging project.",
    `  expected: ${STAGING_PROJECT_ID}`,
    `  actual:   ${created.projectId}`,
    "",
    `Cancel it immediately in the Vercel dashboard (${LIVE_PROJECT_NAME}).`
  );
}

const id = created.id ?? created.uid;
console.log(`  deployment: ${id}`);
console.log("");
process.stdout.write("Building");

// --- Wait for it -------------------------------------------------------------

let state = created.readyState ?? created.status ?? "QUEUED";
const started = Date.now();

while (!["READY", "ERROR", "CANCELED"].includes(state)) {
  if (Date.now() - started > 10 * 60 * 1000) {
    console.log("");
    fail("Still building after 10 minutes — check the Vercel dashboard.");
  }
  await new Promise((r) => setTimeout(r, 5000));
  const current = api(`/v13/deployments/${id}?teamId=${TEAM_ID}`, "GET");
  state = current.readyState ?? current.status;
  process.stdout.write(".");
}

console.log("");
console.log("");

if (state !== "READY") {
  fail(
    `The staging build finished as ${state}.`,
    "",
    "The live site is unaffected. Read the build log with:",
    `  vercel inspect --logs ${id} --scope jcrb-ajc`
  );
}

console.log(`Staging is now running: ${restoreMain ? "main (same as live)" : ref}`);
console.log(`  ${STAGING_URL}`);
console.log("");
if (!restoreMain) {
  console.log("Staff can test there now. The live site is unchanged.");
  console.log("When they are happy, the normal PR flow puts it live.");
  console.log("");
  console.log("Staging returns to mirroring live automatically on the next");
  console.log("merge to main, or straight away with:");
  console.log("  npm run deploy:staging -- --main");
}
