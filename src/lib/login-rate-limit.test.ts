import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
  normalizeEmail,
  getClientIp,
  MAX_ATTEMPTS_PER_EMAIL,
  MAX_ATTEMPTS_PER_IP,
} from "./login-rate-limit";

// ─── Prisma mock ──────────────────────────────────────────────────────────────

vi.mock("@/lib/prisma", () => ({
  prisma: {
    loginAttempt: {
      count: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

import { prisma } from "@/lib/prisma";

type MockFn = ReturnType<typeof vi.fn>;
const mp = prisma as unknown as {
  loginAttempt: {
    count: MockFn;
    findFirst: MockFn;
    create: MockFn;
    deleteMany: MockFn;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mp.loginAttempt.findFirst.mockResolvedValue({ createdAt: new Date() });
  mp.loginAttempt.create.mockResolvedValue({});
  mp.loginAttempt.deleteMany.mockResolvedValue({ count: 0 });
});

describe("normalizeEmail", () => {
  it("lowercases and trims so casing cannot sidestep the counter", () => {
    expect(normalizeEmail("  Admin@JCRB.org ")).toBe("admin@jcrb.org");
  });
});

describe("getClientIp", () => {
  it("takes the left-most x-forwarded-for entry", () => {
    const request = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.5, 70.41.3.18" },
    });
    expect(getClientIp(request)).toBe("203.0.113.5");
  });

  it("falls back to x-real-ip", () => {
    const request = new Request("https://example.com", {
      headers: { "x-real-ip": "203.0.113.9" },
    });
    expect(getClientIp(request)).toBe("203.0.113.9");
  });

  it("returns null when no proxy headers are present", () => {
    expect(getClientIp(new Request("https://example.com"))).toBeNull();
    expect(getClientIp(undefined)).toBeNull();
  });
});

describe("checkLoginRateLimit", () => {
  it("allows an attempt below both thresholds", async () => {
    mp.loginAttempt.count.mockResolvedValue(1);

    const result = await checkLoginRateLimit("user@jcrb.org", "203.0.113.5");

    expect(result.limited).toBe(false);
    expect(result.retryAfterMinutes).toBe(0);
  });

  it("blocks once the per-email threshold is reached", async () => {
    mp.loginAttempt.count.mockImplementation(
      ({ where }: { where: { email?: string } }) =>
        Promise.resolve(where.email ? MAX_ATTEMPTS_PER_EMAIL : 0)
    );

    const result = await checkLoginRateLimit("user@jcrb.org", "203.0.113.5");

    expect(result.limited).toBe(true);
    expect(result.retryAfterMinutes).toBeGreaterThan(0);
  });

  it("blocks a single IP spraying many different accounts", async () => {
    mp.loginAttempt.count.mockImplementation(
      ({ where }: { where: { email?: string } }) =>
        Promise.resolve(where.email ? 1 : MAX_ATTEMPTS_PER_IP)
    );

    const result = await checkLoginRateLimit("user@jcrb.org", "203.0.113.5");

    expect(result.limited).toBe(true);
  });

  it("keys the per-email count on the normalized address", async () => {
    mp.loginAttempt.count.mockResolvedValue(0);

    await checkLoginRateLimit("  Admin@JCRB.org ", null);

    expect(mp.loginAttempt.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ email: "admin@jcrb.org" }),
      })
    );
  });

  it("skips the IP query when no IP is available", async () => {
    mp.loginAttempt.count.mockResolvedValue(0);

    await checkLoginRateLimit("user@jcrb.org", null);

    expect(mp.loginAttempt.count).toHaveBeenCalledTimes(1);
  });

  it("fails open if the database errors, so a limiter fault cannot lock everyone out", async () => {
    mp.loginAttempt.count.mockRejectedValue(new Error("connection lost"));

    const result = await checkLoginRateLimit("user@jcrb.org", "203.0.113.5");

    expect(result.limited).toBe(false);
  });
});

describe("recordFailedLogin", () => {
  it("stores the normalized email and IP, and never a password", async () => {
    await recordFailedLogin("  User@JCRB.org ", "203.0.113.5");

    expect(mp.loginAttempt.create).toHaveBeenCalledWith({
      data: { email: "user@jcrb.org", ipAddress: "203.0.113.5" },
    });
  });

  it("prunes rows that have aged out of the window", async () => {
    await recordFailedLogin("user@jcrb.org", null);

    expect(mp.loginAttempt.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: expect.any(Date) } },
    });
  });

  it("swallows database errors so sign-in still returns a normal failure", async () => {
    mp.loginAttempt.create.mockRejectedValue(new Error("connection lost"));

    await expect(
      recordFailedLogin("user@jcrb.org", null)
    ).resolves.toBeUndefined();
  });
});

describe("clearLoginAttempts", () => {
  it("clears the counter for the normalized email", async () => {
    await clearLoginAttempts("User@JCRB.org");

    expect(mp.loginAttempt.deleteMany).toHaveBeenCalledWith({
      where: { email: "user@jcrb.org" },
    });
  });

  it("swallows database errors so a successful sign-in is not blocked", async () => {
    mp.loginAttempt.deleteMany.mockRejectedValue(new Error("connection lost"));

    await expect(
      clearLoginAttempts("user@jcrb.org")
    ).resolves.toBeUndefined();
  });
});
