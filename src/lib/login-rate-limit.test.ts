import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  reserveLoginAttempt,
  clearLoginAttempts,
  normalizeEmail,
  getClientIp,
  MAX_ATTEMPTS_PER_EMAIL_IP,
  MAX_ATTEMPTS_PER_IP,
  MAX_ATTEMPTS_PER_EMAIL,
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

const IP = "203.0.113.5";
const OTHER_IP = "198.51.100.9";

/**
 * Stubs the three counts the limiter makes. `pair` is the email+IP bucket,
 * `ip` is every email from that IP, `email` is that email from every IP.
 */
function counts({ pair = 0, ip = 0, email = 0 } = {}) {
  mp.loginAttempt.count.mockImplementation(
    ({ where }: { where: { email?: string; ipAddress?: string } }) => {
      if (where.email && where.ipAddress) return Promise.resolve(pair);
      if (where.ipAddress) return Promise.resolve(ip);
      if (where.email) return Promise.resolve(email);
      return Promise.resolve(0);
    }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mp.loginAttempt.findFirst.mockResolvedValue({ createdAt: new Date() });
  mp.loginAttempt.create.mockResolvedValue({});
  mp.loginAttempt.deleteMany.mockResolvedValue({ count: 0 });
  counts();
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

describe("reserveLoginAttempt", () => {
  it("allows an attempt below every threshold", async () => {
    counts({ pair: 1, ip: 3, email: 2 });

    const result = await reserveLoginAttempt("user@jcrb.org", IP);

    expect(result.limited).toBe(false);
  });

  it("blocks once the same email and IP reach the pair threshold", async () => {
    counts({ pair: MAX_ATTEMPTS_PER_EMAIL_IP });

    const result = await reserveLoginAttempt("user@jcrb.org", IP);

    expect(result.limited).toBe(true);
    expect(result.retryAfterMinutes).toBeGreaterThan(0);
  });

  it("blocks one IP spraying many different accounts", async () => {
    counts({ pair: 1, ip: MAX_ATTEMPTS_PER_IP });

    const result = await reserveLoginAttempt("user@jcrb.org", IP);

    expect(result.limited).toBe(true);
  });

  it("blocks a distributed attack on one email via the high backstop", async () => {
    counts({ pair: 1, ip: 2, email: MAX_ATTEMPTS_PER_EMAIL });

    const result = await reserveLoginAttempt("user@jcrb.org", IP);

    expect(result.limited).toBe(true);
  });

  // ── The denial-of-service fix ─────────────────────────────────────────────

  it("does NOT lock a staff member out because an attacker elsewhere failed against their email", async () => {
    // Attacker on another network has burned through the pair limit, which
    // counts against THEIR pair, not this one. The victim's own pair is clean
    // and the email backstop is nowhere near.
    counts({ pair: 0, ip: 0, email: MAX_ATTEMPTS_PER_EMAIL_IP * 3 });

    const result = await reserveLoginAttempt("victim@jcrb.org", OTHER_IP);

    expect(result.limited).toBe(false);
  });

  it("still lets a colleague sign in when someone else on the same IP is locked out", async () => {
    // The shared office IP is busy but under its own cap, and this person's
    // own pair has no failures.
    counts({ pair: 0, ip: MAX_ATTEMPTS_PER_IP - 1, email: 0 });

    const result = await reserveLoginAttempt("colleague@jcrb.org", IP);

    expect(result.limited).toBe(false);
  });

  // ── The race fix ──────────────────────────────────────────────────────────

  it("records the attempt before judging it, so concurrent guesses count against each other", async () => {
    counts({ pair: 1 });

    await reserveLoginAttempt("user@jcrb.org", IP);

    expect(mp.loginAttempt.create).toHaveBeenCalledWith({
      data: { email: "user@jcrb.org", ipAddress: IP },
    });
    // Counted once before the write and once after it.
    const pairCalls = mp.loginAttempt.count.mock.calls.filter(
      ([args]) => args.where.email && args.where.ipAddress
    );
    expect(pairCalls.length).toBeGreaterThanOrEqual(2);
  });

  it("writes nothing when already blocked, so retrying cannot extend the lockout", async () => {
    counts({ pair: MAX_ATTEMPTS_PER_EMAIL_IP });

    await reserveLoginAttempt("user@jcrb.org", IP);

    expect(mp.loginAttempt.create).not.toHaveBeenCalled();
  });

  it("prunes rows that have aged out of the window", async () => {
    counts({ pair: 1 });

    await reserveLoginAttempt("user@jcrb.org", IP);

    expect(mp.loginAttempt.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: expect.any(Date) } },
    });
  });

  it("keys the counters on the normalized address", async () => {
    counts({ pair: 0 });

    await reserveLoginAttempt("  User@JCRB.org ", IP);

    expect(mp.loginAttempt.create).toHaveBeenCalledWith({
      data: { email: "user@jcrb.org", ipAddress: IP },
    });
  });

  it("falls back to counting by email alone when no IP is available", async () => {
    counts({ email: 1 });

    const result = await reserveLoginAttempt("user@jcrb.org", null);

    expect(result.limited).toBe(false);
    expect(mp.loginAttempt.create).toHaveBeenCalledWith({
      data: { email: "user@jcrb.org", ipAddress: null },
    });
  });

  it("fails open if the database errors, so a limiter fault cannot lock everyone out", async () => {
    mp.loginAttempt.count.mockRejectedValue(new Error("connection lost"));

    const result = await reserveLoginAttempt("user@jcrb.org", IP);

    expect(result.limited).toBe(false);
  });

  it("never stores the attempted password", async () => {
    counts({ pair: 0 });

    await reserveLoginAttempt("user@jcrb.org", IP);

    const written = mp.loginAttempt.create.mock.calls[0][0].data;
    expect(Object.keys(written).sort()).toEqual(["email", "ipAddress"]);
  });
});

describe("clearLoginAttempts", () => {
  it("clears only this email and IP, leaving evidence of attacks from elsewhere", async () => {
    await clearLoginAttempts("User@JCRB.org", IP);

    expect(mp.loginAttempt.deleteMany).toHaveBeenCalledWith({
      where: { email: "user@jcrb.org", ipAddress: IP },
    });
  });

  it("clears by email alone when no IP is known", async () => {
    await clearLoginAttempts("user@jcrb.org", null);

    expect(mp.loginAttempt.deleteMany).toHaveBeenCalledWith({
      where: { email: "user@jcrb.org" },
    });
  });

  it("swallows database errors so a successful sign-in is not blocked", async () => {
    mp.loginAttempt.deleteMany.mockRejectedValue(new Error("connection lost"));

    await expect(
      clearLoginAttempts("user@jcrb.org", IP)
    ).resolves.toBeUndefined();
  });
});
