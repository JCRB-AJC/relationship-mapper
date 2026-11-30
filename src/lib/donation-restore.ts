import type { Prisma } from "@prisma/client";

/**
 * Rebuilding a deleted donation from its audit snapshot (issue #76).
 *
 * Soft-delete was the original plan. It was dropped because donations are
 * read in 39 places and the stored fundraiser total is a sum over them, so a
 * single forgotten `deletedAt: null` would quietly misstate how much a
 * campaign had raised — and the obligation to remember it would never end.
 *
 * Nothing in the schema holds a foreign key to Donation, so deleting one
 * destroys nothing else and leaves no dangling references. That makes the row
 * reconstructable on its own, and the audit entry written at delete time
 * holds every column. The donation comes back with its original id, so its
 * own history still points at it.
 *
 * The cost of this choice, stated plainly: a snapshot is a photograph of the
 * row as the schema stood that day. A column added later restores as its
 * default rather than whatever it would have been. That only matters for
 * long-dormant deletions, and is a better trade than 39 filters.
 */

/** Columns that are rebuilt from the snapshot. `updatedAt` is left to Prisma. */
const DATE_FIELDS = [
  "donatedAt",
  "createdAt",
  "calWrittenAt",
  "calSentAt",
] as const;

const SCALAR_FIELDS = [
  "amount",
  "donorName",
  "donorEmail",
  "sponsoredSeats",
  "assumedSeats",
  "seatsUsed",
  "seatsReleased",
  "attendancePlan",
  "isAnonymous",
  "paymentMethod",
  "stripePaymentId",
  "zeffyPaymentId",
  "stripeSubId",
  "isRecurring",
  "recurringInterval",
  "tributeType",
  "tributeName",
  "isTaxDeductible",
  "taxDeductibleAmount",
  "notes",
  "seatsChangeNote",
  "approvalStatus",
  "qbSyncStatus",
  "qbReceiptId",
] as const;

/** Optional links that may no longer exist; each is `SetNull` in the schema. */
export const OPTIONAL_LINKS = [
  "peopleId",
  "partnerId",
  "sponsorshipLevelId",
] as const;

export type Snapshot = Record<string, unknown>;

export type RestoreRefusal =
  | "NOT_A_DELETION"
  | "NO_SNAPSHOT"
  | "ALREADY_EXISTS"
  | "FUNDRAISER_GONE"
  | "PAYMENT_ID_TAKEN";

export const REFUSAL_MESSAGES: Record<RestoreRefusal, string> = {
  NOT_A_DELETION: "That history entry is not a deletion, so there is nothing to restore.",
  NO_SNAPSHOT: "That deletion was recorded without a full copy of the donation, so it cannot be rebuilt.",
  ALREADY_EXISTS: "This donation already exists — it has been restored already.",
  FUNDRAISER_GONE: "The fundraiser this donation belonged to has been deleted, so there is nowhere to restore it to.",
  PAYMENT_ID_TAKEN: "Another donation already uses this Stripe or Zeffy payment reference, most likely because the payment was re-imported after the deletion. Restoring would create a duplicate.",
};

/** Which optional links survived, and which have since been deleted. */
export type LinkResolution = {
  present: Partial<Record<(typeof OPTIONAL_LINKS)[number], string>>;
  dropped: (typeof OPTIONAL_LINKS)[number][];
};

/**
 * Works out which of the snapshot's optional links can be reattached.
 *
 * A person, partner or sponsorship level deleted since is not an error — the
 * schema would have set those to null anyway — but the caller is told, so the
 * restore can say what came back unlinked rather than quietly dropping it.
 */
export function resolveLinks(
  snapshot: Snapshot,
  stillExists: Record<string, boolean>
): LinkResolution {
  const present: LinkResolution["present"] = {};
  const dropped: LinkResolution["dropped"] = [];

  for (const field of OPTIONAL_LINKS) {
    const id = snapshot[field];
    if (typeof id !== "string" || !id) continue;
    if (stillExists[id]) present[field] = id;
    else dropped.push(field);
  }

  return { present, dropped };
}

/**
 * Builds the row to recreate, including the original id so the donation's own
 * audit history continues to refer to it.
 */
export function buildRestorePayload(
  donationId: string,
  fundraiserId: string,
  snapshot: Snapshot,
  links: LinkResolution
): Prisma.DonationUncheckedCreateInput {
  const data: Record<string, unknown> = {
    id: donationId,
    fundraiserId,
    ...links.present,
  };

  for (const field of SCALAR_FIELDS) {
    if (snapshot[field] !== undefined) data[field] = snapshot[field];
  }

  for (const field of DATE_FIELDS) {
    const value = snapshot[field];
    if (typeof value === "string" || value instanceof Date) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) data[field] = parsed;
    }
  }

  // amount drives the fundraiser total, so it must never arrive undefined.
  if (typeof data.amount !== "number") data.amount = 0;

  return data as unknown as Prisma.DonationUncheckedCreateInput;
}

/** Payment references that must be free before the row can come back. */
export function paymentReferences(snapshot: Snapshot): {
  stripePaymentId?: string;
  zeffyPaymentId?: string;
} {
  const refs: { stripePaymentId?: string; zeffyPaymentId?: string } = {};
  if (typeof snapshot.stripePaymentId === "string" && snapshot.stripePaymentId) {
    refs.stripePaymentId = snapshot.stripePaymentId;
  }
  if (typeof snapshot.zeffyPaymentId === "string" && snapshot.zeffyPaymentId) {
    refs.zeffyPaymentId = snapshot.zeffyPaymentId;
  }
  return refs;
}
