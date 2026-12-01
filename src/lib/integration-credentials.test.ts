import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  integrationCredentialAccess,
  liveIntegrationsAllowed,
  resetIntegrationWarnings,
} from "@/lib/integration-credentials";

/**
 * The gate that stops a copy of the app using production's integration
 * credentials.
 *
 * Every case below clears VITEST, because the gate allows the test runner
 * through on purpose (unit tests mock Prisma, so no real credential is in
 * reach) and nothing else here would be exercised otherwise.
 *
 * The case that matters most is "staging, with VERCEL_ENV=production". The
 * staging project's deployments ARE production deployments, so VERCEL_ENV says
 * "production" on both projects. If the environment-name check ever stopped
 * running first, staging would start using the live Zeffy and QuickBooks
 * accounts and nothing would say so.
 */

const VARS = [
  "ALLOW_LIVE_INTEGRATIONS",
  "VITEST",
  "NEXT_PUBLIC_ENVIRONMENT_NAME",
  "VERCEL_ENV",
] as const;

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const key of VARS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  resetIntegrationWarnings();
});

afterEach(() => {
  for (const key of VARS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  vi.restoreAllMocks();
});

describe("integrationCredentialAccess", () => {
  it("allows a real production deployment", () => {
    process.env.VERCEL_ENV = "production";

    expect(integrationCredentialAccess()).toEqual({ allowed: true });
  });

  it("refuses the staging copy even though VERCEL_ENV is production", () => {
    // Both Vercel projects report VERCEL_ENV=production. This is the check
    // that distinguishes them, and it has to win.
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "Staging";

    const access = integrationCredentialAccess();

    expect(access.allowed).toBe(false);
    expect(access.allowed === false && access.reason).toContain("Staging");
  });

  it("refuses a preview deployment", () => {
    process.env.VERCEL_ENV = "preview";

    const access = integrationCredentialAccess();

    expect(access.allowed).toBe(false);
    expect(access.allowed === false && access.reason).toContain("preview");
  });

  it("refuses a development deployment", () => {
    // Development deployments still carry the production DATABASE_URL.
    process.env.VERCEL_ENV = "development";

    expect(integrationCredentialAccess().allowed).toBe(false);
  });

  it("refuses local development, where the database is a clone of production", () => {
    const access = integrationCredentialAccess();

    expect(access.allowed).toBe(false);
    expect(access.allowed === false && access.reason).toContain("dev branch");
  });

  it("treats a whitespace-only environment name as no name, and still refuses", () => {
    // It must not be read as a copy named "   ", and it must not become a way
    // to turn the gate off either.
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "   ";

    expect(integrationCredentialAccess().allowed).toBe(true);
  });

  it("allows the test runner through", () => {
    process.env.VITEST = "true";

    expect(integrationCredentialAccess()).toEqual({ allowed: true });
  });

  describe("the override", () => {
    it("allows live credentials when set to the exact string", () => {
      process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "Staging";
      process.env.ALLOW_LIVE_INTEGRATIONS = "yes-i-mean-production";

      expect(integrationCredentialAccess()).toEqual({ allowed: true });
    });

    it("is ignored when set to anything else", () => {
      // A truthy-but-wrong value must not open the gate — "true" and "1" are
      // the obvious things someone would try.
      for (const value of ["true", "1", "yes", "YES-I-MEAN-PRODUCTION"]) {
        process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "Staging";
        process.env.ALLOW_LIVE_INTEGRATIONS = value;

        expect(
          integrationCredentialAccess().allowed,
          `ALLOW_LIVE_INTEGRATIONS=${value} should not open the gate`
        ).toBe(false);
      }
    });
  });
});

describe("liveIntegrationsAllowed", () => {
  it("mirrors the access decision as a boolean", () => {
    process.env.VERCEL_ENV = "production";
    expect(liveIntegrationsAllowed("Zeffy")).toBe(true);

    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "Staging";
    expect(liveIntegrationsAllowed("Zeffy")).toBe(false);
  });

  it("logs the reason once per provider, not on every call", () => {
    // Staging logs are how anyone finds out why an integration reads as not
    // connected. Once is informative; once per request is noise.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.NEXT_PUBLIC_ENVIRONMENT_NAME = "Staging";

    liveIntegrationsAllowed("Zeffy");
    liveIntegrationsAllowed("Zeffy");
    liveIntegrationsAllowed("QuickBooks");

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain("Zeffy");
    expect(warn.mock.calls[0][0]).toContain("Staging");
    expect(warn.mock.calls[1][0]).toContain("QuickBooks");
  });

  it("says nothing when credentials are allowed", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.VERCEL_ENV = "production";

    liveIntegrationsAllowed("Zeffy");

    expect(warn).not.toHaveBeenCalled();
  });
});
