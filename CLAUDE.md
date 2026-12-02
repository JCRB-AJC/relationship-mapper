# Relationship Mapper — Claude Code Instructions

## CRITICAL RULES (never break these)

1. **Database is PostgreSQL.** The file `prisma/schema.prisma` MUST have `provider = "postgresql"`. If you ever see `provider = "sqlite"`, stop and fix it immediately. Never change the provider to sqlite.

2. **Never remove datasource URLs from schema.prisma.** The `datasource db` block MUST always contain these three lines:
   ```prisma
   datasource db {
     provider  = "postgresql"
     url       = env("DATABASE_URL")
     directUrl = env("DIRECT_URL")
   }
   ```
   If any of these lines are missing, the build will fail and the live site will break.

3. **Do not change the Prisma generator config.** The generator block MUST stay as:
   ```prisma
   generator client {
     provider = "prisma-client-js"
   }
   ```
   Do NOT change it to `prisma-client` or add a custom `output` path. The standard `prisma-client-js` generates into `node_modules/@prisma/client`, which is the only configuration that works reliably on Vercel's serverless environment. The app imports from `@prisma/client` in `src/lib/prisma.ts` — do not change that import path either.

4. **Never push directly to `main`.** All changes go through a pull request from a feature branch. Branch protection is enabled and will reject direct pushes anyway. Follow the workflow in `claude-helpers/Deploy Changes to Live Site.md`.

5. **Always run `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:env`, and `npm run build` before opening a PR.** CI will run these too, but catching them locally is faster and cheaper. `check:env` is easy to forget because it is the only one of the five that CI runs but this list used to omit — it failed PR #112 for a `process.env` reference in a test file.

6. **Do not change `git config user.email`.** Use whatever email is already configured.

7. **Never force-push `main`.** Do not use `git push --force` or `git push -f` against `main`. Force-with-lease is acceptable on your own feature branches (see `claude-helpers/If Something Goes Wrong.md`).

8. **Never commit `.env` or `.env.local`.** Both are gitignored. If you see either staged, unstage it. All production secrets live in Vercel env vars, not in the repo. `.env.example` (tracked) lists every required variable with placeholder values — keep it current when adding new env vars to the app.

9. **Before opening or merging any PR, always run `git status` and show Barry the full list of uncommitted and untracked files.** Ask explicitly: "These files have local changes that are NOT in the PR — should any of them be included?" Do not proceed with the merge until Barry has answered. This prevents changes that exist only on the local machine from being left out of production. Barry is not a developer and may not know that unsaved local changes don't automatically go into a PR.

## Project Overview

- **App:** Relationship Mapper — tracks people, partners, and connections across offices
- **Framework:** Next.js 15 with React 19, TypeScript
- **Database:** PostgreSQL via Prisma ORM (Prisma 6, standard `prisma-client-js` generator)
- **Auth:** NextAuth.js (v5 beta)
- **Styling:** Tailwind CSS
- **Hosting:** Vercel team `jcrb-ajc`, project `relationship-mapper` (auto-deploys from `main` branch; every PR gets a preview URL). Production: `https://jcrb-relationship-mapper.vercel.app`
- **Database hosting:** Neon, installed as a Vercel marketplace integration on the `jcrb-ajc` team (resource `relationship-mapper-db`)
- **Repository:** Public on GitHub at `JCRB-AJC/relationship-mapper` (moved from `ethan-kaseff/relationship-mapper` in September 2026 — see `MIGRATION-LOG-2026-09.md`)
- **Node:** 24.x. `.nvmrc` is the single source of truth — CI reads it via
  `node-version-file`, `engines.node` in `package.json` states the same major
  (Vercel honours it), and both Vercel projects are set to 24.x. Change
  `.nvmrc` and `engines` together; `src/lib/node-version-consistency.test.ts`
  fails CI if any of them drift, or if a workflow pins a version by hand.
  They did drift once: CI ran 22.x while production ran 24.x, so the suite was
  proving the code worked on a runtime nobody was served by.

## Git & Deployment Flow

**Summary:** every change lives on a `work/<slug>` feature branch and reaches production via a PR that passes CI. Vercel auto-deploys `main` and gives every PR a preview URL.

```
  work/fix-foo  ──push──►  GitHub PR  ──CI passes──►  auto-squash-merge  ──►  main  ──►  Vercel deploys
                                                                                   └──►  preview URL per PR
```

Barry and Ethan both use this same flow. Never skip it.

**Always leave the repo clean after a merge.** Once a PR is merged, return to
`main`, `git pull`, delete the merged feature branch with `git branch -D`
(capital D — squash-merges aren't recognized by lowercase `-d`), run
`git remote prune origin`, and confirm `git status` is clean with only `main`
(or branches with genuinely unfinished work) remaining. Full checklist is
step 10 of `claude-helpers/Deploy Changes to Live Site.md`. This prevents stale
branches and junk files from accumulating.

| Barry says | File to read |
|------------|--------------|
| "Let's get started" / start of session / "start work" | `claude-helpers/Before Starting Work.md` |
| "Save" / "commit" | `claude-helpers/Save My Changes Locally.md` |
| "Put it on staging" / "let staff test it" / "put staging back" | `claude-helpers/Put It On Staging.md` |
| "Push" / "deploy" / "push to live" | `claude-helpers/Deploy Changes to Live Site.md` |
| "Something broke" / deploy failed / push rejected | `claude-helpers/If Something Goes Wrong.md` |
| "Staging" / "test site" / "somewhere staff can try things" | `claude-helpers/Staging Site for Staff Testing.md` |

## Environment Variables

- `.env.example` (tracked) — documents every required variable with placeholder values. Update this whenever the app starts reading a new `process.env.X`.
- `.env` (gitignored) — local dev values, pointing at the **dev database branch**, not production (see Database Branches below).
- `.env.local` (gitignored) — per-machine overrides; takes precedence over `.env` in Next.js but **not** in the Prisma CLI, so a database URL here is especially dangerous.
- **Vercel** — production / preview / development environment variables live in the Vercel project settings.
- ⚠️ `vercel env pull` writes **production** values, including the live `DATABASE_URL`. Pulling into a file the tools read points local development back at the live database. `npm run guard:db` catches that, and every command that writes to the database runs it first.

When adding a new integration (Stripe, QuickBooks, etc.):
1. Add the variable to `.env.example` with a placeholder and a short comment.
2. Add it to Vercel for Production (and Preview/Development if needed): `vercel env add`.
3. Add it to the local `.env` / `.env.local` with the real dev value.
4. Reference it in code via `process.env.X`.

## Commands

| Command | What It Does |
|---------|--------------|
| `npm run dev` | Start local dev server |
| `npm run build` | Generate Prisma client + build for production |
| `npm run lint` | Check code for errors (must pass with 0 warnings) |
| `npm run lint:fix` | Auto-fix lint issues |
| `npm run typecheck` | Check TypeScript types |
| `npm test` | Run tests once |
| `npm run db:migrate:new` | Create a migration after changing `schema.prisma` |
| `npm run db:migrate:status` | Check whether the database has all migrations |
| `npm run db:migrate:deploy` | Apply pending migrations (production does this automatically) |
| `npm run db:push` | Push schema without a migration — dev branch only, never production |
| `npm run db:studio` | Open database browser (dev branch; use the Neon console for production) |
| `npm run guard:db` | Check that every local env file points at the dev branch |
| `vercel env pull` | Sync Vercel env vars into a local file — **writes production values, see the warning above** |

## Project Structure

```
src/
  app/              — Pages and API routes (Next.js App Router)
    api/            — REST API endpoints (auth, people, partners, events, stripe, quickbooks, etc.)
    dashboard/      — Main dashboard
    people/         — People list and detail pages
    partners/       — Partner list and detail pages
    relationships/  — Relationship management
    events/         — Event management with seating charts
    fundraisers/    — Fundraising campaigns (Stripe-backed)
    donate/         — Public donation pages
    happenings/     — Ad-hoc event tracking
    interactions/   — Interaction logging
    settings/       — App settings (lookup tables, annual event types)
    help/           — Help page
  components/       — Reusable UI components
    events/         — Event-specific components (modals, invite manager)
    seating/        — Seating chart components (floor plan, tables)
  lib/              — Shared utilities
    prisma.ts       — Prisma client singleton (imports from @prisma/client)
    auth.ts         — NextAuth.js configuration
    api-auth.ts     — API route authentication helpers
    api-error.ts    — Standardized API error responses
    office-filter.ts — Office-level data scoping
    stripe.ts       — Stripe client + helpers
    quickbooks.ts   — QuickBooks OAuth + sync helpers
    constant-contact.ts — Constant Contact OAuth + sync helpers
    currency.ts     — Currency formatting helpers
    validations/    — Zod schemas for request validation
  types/            — TypeScript type definitions
  hooks/            — Custom React hooks
prisma/
  schema.prisma     — Database schema (MUST stay PostgreSQL)
  seed.ts           — Database seeding script
claude-helpers/     — Step-by-step workflow instructions for Barry
.github/workflows/  — CI (lint, typecheck, test, build) — required for merge
```

## Key Architecture Patterns

### API Routes
All API routes follow this pattern:
1. Authenticate with `requireAuth()` or `requireNonConnector()`
2. Validate request body with Zod schemas from `src/lib/validations/`
3. Query database with Prisma, scoped to the user's office
4. Return JSON response or standardized error via `handleApiError()`

### Prisma Schema Rules
- The generator block must stay as `prisma-client-js` with no custom output (see Critical Rule #3)
- The datasource block must keep `url` and `directUrl` (see Critical Rule #2)
- All models use `@@map("snake_case")` for table names
- All fields use `@map("snake_case")` for column names
- Relations use `onDelete: Cascade` on join tables

### Database Branches

**Local development runs against the `dev` branch of the Neon database, never
production** (issue #52, done 2026-11-30). The branch is a copy-on-write clone:
instant to make, free until something changes, and completely separate from the
live data.

Reach it through Vercel → Storage → `relationship-mapper-db` → **Open in Neon**.
There is no separate Neon login; Vercel hands you through. "Reset from parent"
on the branch page refreshes dev data from production.

Two things about this setup that are easy to get wrong:

- Branches created automatically for a Vercel deployment are **deleted when
  that deployment is deleted**. The `dev` branch was created manually with
  auto-delete set to Never. Do not replace it with a deployment-linked one.
- `vercel env pull` writes the **production** `DATABASE_URL` into a local file.
  Whether it wins over `.env` depends on the tool, so the answer is simply not
  to leave it anywhere local.

`scripts/check-db-target.mjs` enforces this. Every command that writes to the
database — `db:push`, `db:seed`, `db:migrate:deploy`, `db:studio`, `setup` —
runs it first and refuses unless **every** local env file points at the host in
`DEV_DB_HOST`. For the rare deliberate case:

```
ALLOW_NON_DEV_DB="yes-i-mean-production" npm run db:studio
```

**Preview deployments read the `dev` branch, not production** (2026-11-30).
It took two attempts, and both are recorded here because the one that failed
looks like it should work.

**What works:** explicit **Preview-scoped** `DATABASE_URL` and `DIRECT_URL`
in the Vercel project, pointing at the dev branch. A project environment
variable takes precedence over whatever the Neon integration injects at
deploy time.

**What does not work:** *removing* `DATABASE_URL` from the Preview
environment and expecting the Neon integration to give each preview its own
branch. Its settings page says preview branches are created automatically —
none ever is, and Neon still holds exactly `main` and `dev`. The preview went
on reaching production, because something outside the project environment
variables (almost certainly the integration) supplies a connection at deploy
time. Absence of a variable is not isolation; only an explicit one wins.

**How to verify, and how not to:**

- A passing Vercel check proves nothing. The build runs `prisma generate` and
  `next build`, neither of which connects to a database, and previews skip
  migrations. A preview with no database at all still builds green.
- Test at **runtime**, with a record that exists in one branch only.
  `GET /api/donate/<slug>` is public and returns either the fundraiser or a
  404, which makes it a clean probe. `test2-local-db` was created in dev only
  and 404s on production.
- The donate *page* is useless as a probe: it renders client-side and returns
  HTTP 200 for a slug that does not exist. Read the API, not the page.
- `vercel env add` needs `--environment preview --yes`; the deprecated
  positional form (`vercel env add NAME preview`) stops on an interactive
  "Git branch?" prompt and adds nothing while still exiting 0.

**Still true, and not fixed by this:**

- `scripts/vercel-build.sh` runs migrations only when
  `VERCEL_ENV=production`. Keep it that way. Previews now point at dev, but
  *development* deployments still carry the production `DATABASE_URL`, and a
  migration from an unmerged branch has no business touching live donor data.
- Preview URLs sit behind Vercel SSO, so they are still not a place to send
  staff to test without Vercel accounts. Separating the database did not
  change that; a dedicated staging deployment would.
- The `dev` branch is a clone of production, so it holds real donor records.
  "Not production" is not "not sensitive".

### Staging Site

**https://relationship-mapper-staging-jcrb-ajc.vercel.app** — a public copy of
the app for staff to test against, added 2026-11-30. Staff guide:
`claude-helpers/Staging Site for Staff Testing.md`.

It is a **second Vercel project** (`relationship-mapper-staging`, same team,
same GitHub repo), not a custom environment. That shape was chosen because
Vercel Authentication covers every environment except Production, so a
`staging` custom environment would sit behind the same SSO wall that makes
preview URLs useless for staff. A separate project's *production* deployments
are public by default — no custom domain and no protection exception needed.

How it is wired:

- Deploys from `main`, so by default it runs exactly what is live — a safe
  sandbox rather than a preview of unreleased work. `npm run deploy:staging`
  puts a branch on it on demand for staff testing (see below); the next merge
  to `main` returns it to mirroring live.
- **Preview deployments are disabled on that project**, so opening a PR does
  not build twice. Do not re-enable them; `vercel.json` cannot express this,
  because both projects read the same file.
- Node is pinned to **24.x** to match production and `.nvmrc`.
- Its own Neon branch, its own `NEXTAUTH_SECRET`, `AUTH_SECRET` and
  `ENCRYPTION_KEY`. None copied from production: a staging session cookie is
  worthless on the live site, and staging cannot decrypt production's secrets.
- No Stripe, QuickBooks, Constant Contact or Zeffy credentials, so those read
  as not connected.
- `RESEND_API_KEY` is set to a deliberately invalid value rather than left
  unset. `src/lib/resend.ts` constructs its client at import time and throws
  without a key, which would break the build. An invalid key keeps the app up
  and makes sending fail — which is what staging should do.
- `VERCEL_ENV` is `production` in that project, so `scripts/vercel-build.sh`
  applies migrations to the **staging** branch on every deploy. That is
  correct and needs no special case.

### Staff testing before release

Staging deploys from `main`, which *is* production, so on its own it can never
show staff anything before release. `npm run deploy:staging`
(`scripts/deploy-to-staging.mjs`) closes that gap: it builds the current branch
onto the staging project's production URL through Vercel's Git integration, so
staging runs the candidate while the live site is untouched.

```
build it ──► "put it on staging" ──► staff test ──► "push to live" ──► PR ──► main ──► LIVE
```

- Deploys from **GitHub**, not from the local machine, so the branch must be
  pushed and not ahead of its remote. The script refuses otherwise rather than
  letting staff test the wrong code.
- Refuses on `main` — staging already mirrors it. `-- --main` restores it.
- Overrides `NEXT_PUBLIC_ENVIRONMENT_NAME` for that build only, so the banner
  names the branch and a staff bug report is attributable. Still non-empty, so
  the credential gate below stays shut.
- The staging project id is hardcoded and the response is checked against it.
  There is no code path to the live project.
- Migrations apply to the **staging** database, so a schema change gets tested
  too. One-way: if the migration is later rewritten, reset staging from parent.
- Staff approval is not release approval. The normal PR flow still applies, and
  Barry still gives the explicit go-ahead.

`src/lib/deploy-to-staging-guard.test.ts` holds the refusals.

### Integration credentials on copies of the app

A "Reset from parent" re-copies production's real integration tokens into a
database served from a public URL. Three things stop that mattering, listed
strongest first.

**1. A copy of the app refuses to use a stored credential at all.**
`src/lib/integration-credentials.ts` is the gate; every read of
`integrationToken` calls `liveIntegrationsAllowed()` first. Integrations read
as "not connected" on staging, previews and local development whatever is in
the database, so a reset cannot reconnect them — the rule is in the code, not
the data.

It requires positive evidence of production rather than evidence of a copy, so
a misconfiguration turns integrations off where they should be on, not on where
they should be off. **`VERCEL_ENV` is `production` on both Vercel projects**, so
it cannot tell them apart; `NEXT_PUBLIC_ENVIRONMENT_NAME` is what does, and it
must be checked first. That is the same variable that draws the warning banner,
deliberately: lose it and staging starts using live integrations, but the banner
vanishes at the same moment, which is obvious to anyone looking at the site.

`src/lib/integration-credentials-coverage.test.ts` fails CI if a file reads a
credential without the gate — which is how a new integration would otherwise
reintroduce the hole.

Local development is included, because the `dev` branch is also a clone of
production. `ALLOW_LIVE_INTEGRATIONS="yes-i-mean-production"` overrides it for
the rare deliberate case. Never set that on a Vercel project.

**2. Every staging deploy scrubs the rows.** `scripts/vercel-build.sh` runs
`scripts/scrub-staging-tokens.mjs` after migrations when **both**
`NEXT_PUBLIC_ENVIRONMENT_NAME` and `STAGING_DB_HOST` are set on the project. A
forgotten reset is then cleaned up by the next merge instead of lingering.

In a Vercel build the script reads the project's own `DATABASE_URL`; outside one
it only ever reads `STAGING_DATABASE_URL`, so the fallback cannot fire on a
laptop pointed at the dev branch. `STAGING_DB_HOST` must still match the host,
which is what keeps this off the live project.

The two failure modes differ on purpose: a scrub that *fails* with
`STAGING_DB_HOST` set fails the build, because the identification is wrong; a
*missing* `STAGING_DB_HOST` warns and carries on, because the feature is
unconfigured rather than broken and layer 1 is the protection that matters.
`src/lib/vercel-build-scrub.test.ts` holds both paths.

`STAGING_DB_HOST` is set on the staging project (2026-11-30), so layer 2 is
live. Never set it on the live project.

One surprise worth knowing if you ever debug that script: importing
`@prisma/client` loads the repo's `.env` into `process.env` as a side effect,
whatever the working directory. So its lookups see the local `.env` even when
run from elsewhere, and a test that needs to hide `STAGING_DATABASE_URL` has to
set it to `""` rather than simply leave it unset.

**3. `npm run db:scrub-staging` removes the rows on demand.** Hygiene, not
protection, and **nobody has to remember it**. Layer 1 is what stops a copy
using a credential, and it does not depend on this having been run; layer 2
clears the rows at the next merge to `main`. Run it after a reset only to have
them gone immediately rather than at the next deploy.

Do not describe a window of exposure here, because there isn't one for *using*
the credentials — only encrypted rows sitting in a table that staging cannot
decrypt and the gate will not read. An earlier version of this section said the
deploy hook "shortens the window; it does not remove it", which read back as
urgency and produced exactly that overstatement to Barry on 2026-12-02: he was
told staging had held working keys to the live Zeffy account for a few minutes.
It had not.

`npm run db:scrub-staging -- --check-only` reports which database it would act
on and exits without connecting or deleting — a safe way to confirm a machine's
configuration.

`src/lib/staging-scrub-guard.test.ts` holds the guard that stops that script
running anywhere but staging. Its cases use `--check-only`: letting a correct
connection string run on to a real connection attempt against a fixture
hostname made them wait on DNS, which failed intermittently at the 5s timeout
and would have broken CI on unrelated PRs. No test here touches the network.

### Database Migrations

Schema changes go through **migration files**, not `db push`. Production
applies them automatically: `vercel.json` runs `scripts/vercel-build.sh`,
which runs `prisma migrate deploy` on production builds before building.

Why it matters: before this, nothing in the deploy path created tables. The
`login_attempt` table existed only because someone ran `db push` by hand, so
a rebuilt database would have silently switched off brute-force protection.

When you change `prisma/schema.prisma`:
1. Run `npm run db:migrate:new` to create a migration file.
2. Commit the generated folder under `prisma/migrations/` with your change.
3. Merging deploys it — the production build applies it before building, and
   a failed migration fails the build rather than shipping broken code.

**Do not run `npm run db:push` against the production database.** It changes
the schema without recording a migration, so the database and the migration
history drift apart and the next real migration can fail. Preview and
development deployments deliberately skip migrations because they share the
production `DATABASE_URL`.

### Donation Audit Log

Every change to a donation is recorded in `donation_audit_log` (issue #76).
Once Network for Good is retired this app is the only place donation details
live — QuickBooks holds daily deposit totals, not transactions — so history
that is not captured cannot be reconstructed.

If you write a donation, call `recordDonationChange()` from
`src/lib/donation-audit.ts` **inside the same transaction**, passing the `tx`
client. It fails closed: if the history cannot be written, the change is not
made. A donation that fails to save is visible and fixable; one that saves
with no history is invisible and permanent.

`src/lib/donation-audit-coverage.test.ts` fails CI if a file writes donations
without recording the change. The audit table has no foreign key to
`Donation` on purpose — the entry written when a donation is deleted has to
outlive the row it describes.

A deleted donation is restored from its audit entry, not soft-deleted. Issue
#76 originally proposed a `deletedAt` column, written in June before the audit
log existed — at the time there was nowhere else for a deleted donation's
details to live. The entry now holds the full record, so
`src/lib/donation-restore.ts` puts the row back with its original id, and
`deletedAt` was dropped rather than deferred: it would have added a filter to
every donation query to reach the same end, and a query that forgets the
filter shows deleted donations as live. Do not reintroduce it without a
reason the audit entry cannot cover.

Each donation's own history is on the Donations tab behind a read-only
History link, open to anyone who can read donations. The office-wide list and
the CSV export stay admin-only in Settings.

Editing, deleting, approving and QuickBooks-syncing a donation require an
admin (`requireAdmin`); creating one and updating seats, CAL dates and the
seating plan do not. `src/lib/donation-permissions.test.ts` holds that split
as a table and fails CI if a guard changes or a new donation endpoint is
added without being classified.

### Validation
- Every API route that accepts a body uses Zod schemas from `src/lib/validations/`
- Schemas are re-exported from `src/lib/validations/index.ts`
- When adding new fields to a Prisma model, also update the matching validation schema
