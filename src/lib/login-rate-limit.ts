import { prisma } from "@/lib/prisma";

/**
 * Brute-force protection for password sign-in.
 *
 * Failed attempts are recorded in the `login_attempt` table rather than in
 * memory, because Vercel runs several server instances and an in-memory
 * counter would only limit guesses against whichever instance happened to
 * serve the request.
 *
 * Passkey sign-in is deliberately NOT rate limited: it is a cryptographic
 * challenge/response that cannot be guessed, so the only effect would be
 * locking out legitimate users.
 */

/** Failed attempts allowed for a single email address within the window. */
export const MAX_ATTEMPTS_PER_EMAIL = 5;

/**
 * Failed attempts allowed from a single IP address within the window, across
 * all email addresses. Stops an attacker spraying one common password over
 * many accounts while staying under the per-email limit.
 */
export const MAX_ATTEMPTS_PER_IP = 20;

/** How long the lockout window is, in minutes. */
export const WINDOW_MINUTES = 15;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Best-effort client IP. Vercel sets `x-forwarded-for`; the left-most entry is
 * the original client. Returns null locally or if the header is absent, in
 * which case only the per-email limit applies.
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

/**
 * Returns whether this email/IP has exceeded the allowed number of failed
 * sign-in attempts.
 *
 * Fails open: if the database query errors, sign-in proceeds to the normal
 * password check rather than locking everyone out. A limiter outage must not
 * become an availability outage.
 */
export async function checkLoginRateLimit(
  email: string,
  ipAddress?: string | null
): Promise<RateLimitResult> {
  const since = windowStart();
  const normalized = normalizeEmail(email);

  try {
    const [emailAttempts, ipAttempts] = await Promise.all([
      prisma.loginAttempt.count({
        where: { email: normalized, createdAt: { gte: since } },
      }),
      ipAddress
        ? prisma.loginAttempt.count({
            where: { ipAddress, createdAt: { gte: since } },
          })
        : Promise.resolve(0),
    ]);

    const limited =
      emailAttempts >= MAX_ATTEMPTS_PER_EMAIL ||
      ipAttempts >= MAX_ATTEMPTS_PER_IP;

    if (!limited) return { limited: false, retryAfterMinutes: 0 };

    // Report time remaining based on the oldest attempt still inside the
    // window, so the message counts down rather than always saying 15 minutes.
    const oldest = await prisma.loginAttempt.findFirst({
      where: {
        createdAt: { gte: since },
        ...(emailAttempts >= MAX_ATTEMPTS_PER_EMAIL
          ? { email: normalized }
          : { ipAddress }),
      },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    });

    const elapsedMs = oldest ? Date.now() - oldest.createdAt.getTime() : 0;
    const remainingMinutes = Math.max(
      1,
      Math.ceil(WINDOW_MINUTES - elapsedMs / 60000)
    );

    return { limited: true, retryAfterMinutes: remainingMinutes };
  } catch (error) {
    console.error("Login rate-limit check failed; allowing attempt:", error);
    return { limited: false, retryAfterMinutes: 0 };
  }
}

/**
 * Records one failed password attempt and opportunistically prunes rows that
 * have aged out of the window, so the table does not grow without bound.
 */
export async function recordFailedLogin(
  email: string,
  ipAddress?: string | null
): Promise<void> {
  try {
    await prisma.loginAttempt.create({
      data: { email: normalizeEmail(email), ipAddress: ipAddress ?? null },
    });
    await prisma.loginAttempt.deleteMany({
      where: { createdAt: { lt: windowStart() } },
    });
  } catch (error) {
    console.error("Could not record failed login attempt:", error);
  }
}

/** Clears the counter for an email after a successful sign-in. */
export async function clearLoginAttempts(email: string): Promise<void> {
  try {
    await prisma.loginAttempt.deleteMany({
      where: { email: normalizeEmail(email) },
    });
  } catch (error) {
    console.error("Could not clear login attempts:", error);
  }
}
