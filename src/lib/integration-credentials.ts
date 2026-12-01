/**
 * Whether this copy of the app may use the integration credentials stored in
 * its database.
 *
 * The problem this solves: the Neon `staging` and `dev` branches are
 * copy-on-write clones of production, so they arrive holding production's real
 * OAuth tokens and API keys (Zeffy, QuickBooks, Constant Contact, Stripe,
 * Anthropic). The staging site is served from a PUBLIC URL. Deleting those
 * rows — `npm run db:scrub-staging` — works, but only if somebody remembers to
 * run it after every "Reset from parent", and a manual step that must follow a
 * manual action will eventually be missed.
 *
 * So the rule lives here instead of in the data. A copy of the app refuses to
 * read a stored credential at all, whatever happens to be in its database. A
 * reset cannot undo that, because there is nothing to re-copy — the check is in
 * the code.
 *
 * Integrations then read as simply "not connected", which every call site
 * already handles and which is the documented intent for staging.
 *
 * ## Fail safe, not fail open
 *
 * The check requires positive evidence of production rather than positive
 * evidence of a copy. A misconfiguration therefore turns integrations OFF in a
 * place they should be on — visible and harmless — instead of turning them ON
 * in a place they should be off.
 *
 * `VERCEL_ENV` is "production" on BOTH Vercel projects, because the staging
 * project's deployments are its own production deployments (that is what makes
 * them public, and why staging is a separate project rather than a custom
 * environment). So `VERCEL_ENV` alone cannot tell the two apart, and the
 * `NEXT_PUBLIC_ENVIRONMENT_NAME` check below is load-bearing: it must come
 * first.
 *
 * That variable is the same one that draws the amber warning banner. Sharing it
 * is deliberate — the security gate and the visible banner now share a fate. If
 * staging ever loses the variable, the integrations come back on, but the
 * banner disappears at the same time, which is obvious to anyone who opens the
 * site. A silent failure becomes a loud one.
 *
 * ## Escape hatch
 *
 * Set ALLOW_LIVE_INTEGRATIONS to the override string to use real credentials
 * somewhere this would otherwise refuse. It exists for the rare deliberate
 * case, in the same spirit as ALLOW_NON_DEV_DB in scripts/check-db-target.mjs.
 * Do not set it on the staging project.
 */

const OVERRIDE = "yes-i-mean-production";

export type CredentialAccess =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Whether stored integration credentials may be read, and if not, why.
 *
 * Recomputed on each call rather than cached: Next.js server code and the test
 * suite both change the environment between calls, and this is only a handful
 * of string comparisons.
 */
export function integrationCredentialAccess(): CredentialAccess {
  if (process.env.ALLOW_LIVE_INTEGRATIONS?.trim() === OVERRIDE) {
    return { allowed: true };
  }

  // Unit tests mock the Prisma client, so no real credential is ever in reach.
  // Gating them would only mean every integration test had to set the override.
  if (process.env.VITEST) {
    return { allowed: true };
  }

  // A named environment means this is a copy of the app. Checked before
  // VERCEL_ENV because staging's deployments are "production" deployments.
  const environmentName = process.env.NEXT_PUBLIC_ENVIRONMENT_NAME?.trim();
  if (environmentName) {
    return {
      allowed: false,
      reason: `this is the ${environmentName} copy of the app`,
    };
  }

  const vercelEnv = process.env.VERCEL_ENV?.trim();

  // Preview deployments read the Neon dev branch; development deployments still
  // carry the production DATABASE_URL. Neither should act on real credentials.
  if (vercelEnv && vercelEnv !== "production") {
    return {
      allowed: false,
      reason: `this is a Vercel ${vercelEnv} deployment`,
    };
  }

  if (vercelEnv === "production") {
    return { allowed: true };
  }

  // Anything left is a local run. Local development points at the Neon dev
  // branch, which is also a clone of production, so its tokens are real ones.
  return {
    allowed: false,
    reason: "local development runs against the Neon dev branch",
  };
}

const warned = new Set<string>();

/**
 * True when stored integration credentials may be read.
 *
 * Call this before reading an `integrationToken` row. On a refusal, take the
 * call site's existing "not connected" path, so each function keeps the
 * contract its callers already expect.
 */
export function liveIntegrationsAllowed(provider?: string): boolean {
  const access = integrationCredentialAccess();
  if (access.allowed) return true;

  // Log once per provider per process. Without this, "not connected" on
  // staging looks like a bug rather than a decision.
  const key = provider ?? "(all)";
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(
      `Integration credentials are not in use${
        provider ? ` for ${provider}` : ""
      }: ${access.reason}. Stored credentials belong to production and are ` +
        "ignored here."
    );
  }

  return false;
}

/** Test seam: forget which providers have already logged. */
export function resetIntegrationWarnings(): void {
  warned.clear();
}
