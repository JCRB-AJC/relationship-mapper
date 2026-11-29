import { prisma } from "@/lib/prisma";

/**
 * Brute-force protection for password sign-in.
 *
 * Failed attempts are recorded in the `login_attempt` table rather than in
 * memory, because Vercel runs several server instances and an in-memory
 * counter would only limit guesses against whichever instance served the
 * request.
 *
 * Three thresholds, deliberately layered. The first version counted only by
 * email, which meant anyone who knew a staff address could lock that person
 * out of password sign-in indefinitely — protection against guessing bought
 * at the price of a trivial denial of service.
 *
 *   email + IP   the real control. An attacker on another network cannot
 *                reach it, so they cannot lock anyone out.
 *   IP           stops one host spraying a common password across many
 *                accounts while staying under the per-pair limit.
 *   email        a high backstop against a distributed attack on one
 *                account. Set well above anything a person would trigger.
 *
 * Passkey sign-in is deliberately NOT rate limited: it is a cryptographic
 * challenge/response that cannot be guessed, so limiting it would only lock
 * out legitimate users.
 */

/** Failed attempts allowed for one email from one IP within the window. */
export const MAX_ATTEMPTS_PER_EMAIL_IP = 5;

/** Failed attempts allowed from one IP across all emails within the window. */
export const MAX_ATTEMPTS_PER_IP = 20;

/**
 * Failed attempts allowed against one email from all IPs within the window.
 * High on purpose: low enough to blunt a distributed attack, high enough that
 * it is not a practical way to lock a colleague out.
 */
export const MAX_ATTEMPTS_PER_EMAIL = 50;

/** How long the window is, in minutes. */
export const WINDOW_MINUTES = 15;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Best-effort client IP. Vercel sets `x-forwarded-for`; the left-most entry is
 * the original client. Returns null locally or if the header is absent, in
 * which case the per-pair limit falls back to counting by email alone.
 */
export function getClientIp(request?: Request): string | null {
  const forwarded = request?.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request?.headers.get("x-real-ip")?.trim() || null;
}

function windowStart(): Date {
  return new Date(Date.now() - WINDOW_MINUTES * 60 * 1000);
}

export type RateLimitResult = {
  limited: boolean;
  /** Minutes until the oldest counted attempt falls out of the window. */
  retryAfterMinutes: number;
};

const ALLOWED: RateLimitResult = { limited: false, retryAfterMinutes: 0 };

/**
 * The limiter fails open, so a fault here is invisible except in the logs.
 * A missing table is not a transient outage — it means brute-force
 * protection is simply not running — so it gets a message that says exactly
 * that, rather than being reported as a database hiccup.
 *
 * P2021 is Prisma's "table does not exist in the current database".
 */
function describeLimiterFailure(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;

  if (code === "P2021") {
    return (
      "BRUTE-FORCE PROTECTION IS NOT ACTIVE: the login_attempt table is " +
      "missing from this database, so password attempts are not being " +
      "counted. Apply migrations with `npm run db:migrate:deploy`."
    );
  }

  return "Login rate-limit check failed; allowing attempt:";
}

async function minutesUntilClear(
  where: Record<string, unknown>
): Promise<number> {
  const oldest = await prisma.loginAttempt.findFirst({
    where: { ...where, createdAt: { gte: windowStart() } },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });

  const elapsedMs = oldest ? Date.now() - oldest.createdAt.getTime() : 0;
  return Math.max(1, Math.ceil(WINDOW_MINUTES - elapsedMs / 60000));
}

/**
 * Evaluates all three thresholds.
 *
 * `selfCounted` says whether the attempt being judged is already among the
 * rows counted. Before the attempt is recorded, N previous failures means the
 * limit is reached at N >= MAX. Afterwards the same attempt is included, so
 * the Nth try must still be allowed and only N > MAX is over the line.
 * Getting this wrong costs the caller their last attempt.
 */
async function evaluateLimits(
  email: string,
  ipAddress: string | null,
  selfCounted: boolean
): Promise<RateLimitResult> {
  const since = windowStart();
  const over = (count: number, max: number) =>
    selfCounted ? count > max : count >= max;

  // When no IP is available the pair limit degrades to counting by email,
  // which is the stricter reading and the safer default.
  const pairWhere = ipAddress ? { email, ipAddress } : { email };

  const [pairCount, ipCount, emailCount] = await Promise.all([
    prisma.loginAttempt.count({
      where: { ...pairWhere, createdAt: { gte: since } },
    }),
    ipAddress
      ? prisma.loginAttempt.count({
          where: { ipAddress, createdAt: { gte: since } },
        })
      : Promise.resolve(0),
    prisma.loginAttempt.count({
      where: { email, createdAt: { gte: since } },
    }),
  ]);

  if (over(pairCount, MAX_ATTEMPTS_PER_EMAIL_IP)) {
    return { limited: true, retryAfterMinutes: await minutesUntilClear(pairWhere) };
  }
  if (ipAddress && over(ipCount, MAX_ATTEMPTS_PER_IP)) {
    return { limited: true, retryAfterMinutes: await minutesUntilClear({ ipAddress }) };
  }
  if (over(emailCount, MAX_ATTEMPTS_PER_EMAIL)) {
    return { limited: true, retryAfterMinutes: await minutesUntilClear({ email }) };
  }

  return ALLOWED;
}

/**
 * Records this attempt and reports whether it is allowed to proceed.
 *
 * Call this BEFORE comparing the password. The attempt row is written first
 * and the thresholds are then re-evaluated, which closes a race in the first
 * version: it counted, spent ~100ms in bcrypt, and only then recorded the
 * failure, so a burst of concurrent guesses all passed the count before any
 * of them had been written.
 *
 * The pre-check avoids writing a row when the caller is already blocked, so
 * someone repeatedly retrying cannot keep pushing their own window forward.
 *
 * Fails open: if the database errors, sign-in proceeds to the normal password
 * check rather than locking everyone out. A limiter fault must not become an
 * availability outage.
 */
export async function reserveLoginAttempt(
  email: string,
  ipAddress?: string | null
): Promise<RateLimitResult> {
  const normalized = normalizeEmail(email);
  const ip = ipAddress ?? null;

  try {
    // Already blocked: report it without recording anything further.
    const before = await evaluateLimits(normalized, ip, false);
    if (before.limited) return before;

    await prisma.loginAttempt.create({
      data: { email: normalized, ipAddress: ip },
    });

    // Re-evaluate with this attempt counted, so concurrent requests see each
    // other instead of all slipping through on a stale count.
    const after = await evaluateLimits(normalized, ip, true);

    // Opportunistic prune so the table does not grow without bound.
    await prisma.loginAttempt.deleteMany({
      where: { createdAt: { lt: windowStart() } },
    });

    return after;
  } catch (error) {
    console.error(describeLimiterFailure(error), error);
    return ALLOWED;
  }
}

/**
 * Clears the counter after a successful sign-in.
 *
 * Scoped to the email/IP pair when an IP is known, so one person signing in
 * successfully does not wipe the evidence of an attack on the same account
 * from somewhere else.
 */
export async function clearLoginAttempts(
  email: string,
  ipAddress?: string | null
): Promise<void> {
  const normalized = normalizeEmail(email);

  try {
    await prisma.loginAttempt.deleteMany({
      where: ipAddress
        ? { email: normalized, ipAddress }
        : { email: normalized },
    });
  } catch (error) {
    console.error("Could not clear login attempts:", error);
  }
}
