import type { Prisma } from "@prisma/client";

/**
 * Append-only change history for donations (issue #76).
 *
 * Once Network for Good is retired, this app is the only place donation
 * details live — QuickBooks records daily deposit totals, not transactions.
 * A change that is not captured here cannot be reconstructed later, which is
 * why this fails closed: if the history cannot be written, the change is not
 * made.
 *
 * That is a deliberate trade. A donation that fails to save is visible and
 * fixable; a donation that saves with no history is invisible and permanent.
 * Every caller writes inside a transaction, so the donation and its history
 * land together or not at all.
 */

export type AuditAction =
  | "CREATED"
  | "UPDATED"
  | "DELETED"
  | "APPROVED"
  | "REATTRIBUTED"
  | "RESTORED";

export type ActorType = "USER" | "STRIPE_WEBHOOK" | "ZEFFY_SYNC" | "SYSTEM";

/**
 * The actor behind a change. "USER" is resolved from the session; the others
 * are for changes that arrive without one, so the log never has to guess or
 * leave the actor blank.
 */
export type Actor =
  | { type: "USER" }
  | { type: Exclude<ActorType, "USER">; label?: string };

/**
 * Just enough of the Prisma client to write a row. Accepting this rather than
 * the client itself is what lets callers pass a transaction client, so the
 * history is written in the same transaction as the change it describes.
 */
export type AuditClient = {
  // Method syntax on purpose: TypeScript checks method parameters
  // bivariantly, which is what lets both the real Prisma client and a
  // transaction client satisfy this narrower shape.
  donationAuditLog: {
    create(args: {
      data: Prisma.DonationAuditLogUncheckedCreateInput;
    }): Promise<unknown>;
  };
};

/** A donation as far as this module cares: a bag of fields. */
export type DonationLike = Record<string, unknown>;

/**
 * Fields that are noise in a history: identity and bookkeeping timestamps
 * that change on every write and say nothing about what a person did.
 */
const IGNORED_FIELDS = new Set(["id", "createdAt", "updatedAt"]);

export type FieldChange = { from: unknown; to: unknown };

/** Normalises values so a Date and its ISO string are not reported as a change. */
function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined) return null;
  return value;
}

/**
 * Returns only the fields that actually changed, as { field: { from, to } }.
 * Returns null when nothing changed, so an unchanged save does not create a
 * history entry that says nothing.
 */
export function diffDonation(
  before: DonationLike,
  after: DonationLike
): Record<string, FieldChange> | null {
  const changes: Record<string, FieldChange> = {};

  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const field of fields) {
    if (IGNORED_FIELDS.has(field)) continue;

    const from = normalize(before[field]);
    const to = normalize(after[field]);

    // A field must appear in both sides to be compared. `after` may be a
    // partial update, and `before` may be a partially-selected row — in
    // either case the missing side says nothing about what changed, and
    // guessing invented entries like "donorEmail: null -> ..." on a refund.
    if (!(field in after) || !(field in before)) continue;

    if (JSON.stringify(from) !== JSON.stringify(to)) {
      changes[field] = { from, to };
    }
  }

  return Object.keys(changes).length > 0 ? changes : null;
}

/** Serialises a donation for storage, turning Dates into ISO strings. */
function toSnapshot(donation: DonationLike): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(donation)) {
    out[key] = normalize(value);
  }
  return out;
}

async function resolveActor(actor: Actor) {
  if (actor.type !== "USER") {
    return {
      actorType: actor.type,
      actorId: null,
      actorEmail: null,
      actorName: actor.label ?? null,
    };
  }

  // Imported here rather than at the top of the file on purpose. Webhook and
  // sync callers have no session, and a static import would pull NextAuth
  // (and therefore next/server) into every module that records a change,
  // including library code that runs outside a request.
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  const user = session?.user as
    | { id?: string; email?: string; name?: string }
    | undefined;

  return {
    actorType: "USER" as const,
    actorId: user?.id ?? null,
    actorEmail: user?.email ?? null,
    actorName: user?.name ?? null,
  };
}

export type RecordChangeInput = {
  action: AuditAction;
  actor: Actor;
  donationId: string;
  fundraiserId: string;
  officeId: string;
  /** State before the change. Required for UPDATED and DELETED. */
  before?: DonationLike | null;
  /** State after the change. Absent for DELETED. */
  after?: DonationLike | null;
  ipAddress?: string | null;
};

/**
 * Writes one history entry. Pass the transaction client wherever the donation
 * itself is written in a transaction, so the two cannot diverge.
 *
 * Throws if the entry cannot be written — see the note at the top of the file.
 */
export async function recordDonationChange(
  client: AuditClient,
  input: RecordChangeInput
): Promise<void> {
  const {
    action,
    actor,
    donationId,
    fundraiserId,
    officeId,
    before,
    after,
    ipAddress,
  } = input;

  const resolved = await resolveActor(actor);

  const changes =
    before && after ? diffDonation(before, after) : null;

  // The deleted state is the whole point of the entry, so a delete always
  // carries the full prior record. Creates carry the resulting record.
  const snapshot =
    action === "DELETED"
      ? toSnapshot(before ?? {})
      : action === "CREATED" || action === "RESTORED"
        ? toSnapshot(after ?? {})
        : null;

  // Denormalised so the log can be read and reconciled on its own, including
  // for a donation that no longer exists.
  const current = (after ?? before ?? {}) as DonationLike;

  const data: Prisma.DonationAuditLogUncheckedCreateInput = {
      donationId,
      fundraiserId,
      officeId,
      action,
      ...resolved,
      ipAddress: ipAddress ?? null,
      // Safe to assert: normalize() has already turned Dates into strings and
      // everything else here came out of Prisma scalars, so the contents are
      // JSON values. Prisma's input type just cannot see that through
      // `unknown`.
      changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined,
      snapshot: (snapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      amount: typeof current.amount === "number" ? current.amount : null,
      qbSyncStatus:
        typeof current.qbSyncStatus === "string" ? current.qbSyncStatus : null,
    paymentMethod:
      typeof current.paymentMethod === "string" ? current.paymentMethod : null,
  };

  await client.donationAuditLog.create({ data });
}
