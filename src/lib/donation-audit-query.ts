import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

/**
 * Shared query logic for the donation change history (issue #76).
 *
 * The on-screen view and the CSV export both use this, so "export what you
 * are looking at" is true by construction. If the two parsed their own
 * filters they could drift — an export quietly covering a different set of
 * rows than the table above it is the kind of thing nobody notices until a
 * reconciliation disagrees.
 */

export const ACTIONS = new Set([
  "CREATED",
  "UPDATED",
  "DELETED",
  "APPROVED",
  "REATTRIBUTED",
  "RESTORED",
]);

export type Viewer = { role: string; officeId: string };

/**
 * Turns request parameters into a `where` clause.
 *
 * The office scope is applied here rather than left to callers: the log holds
 * donor names, amounts and email addresses, so it follows the same boundary
 * as the donations themselves, and a new reader of this data should not have
 * to remember that.
 */
export function buildAuditWhere(
  searchParams: URLSearchParams,
  user: Viewer
): Prisma.DonationAuditLogWhereInput {
  const where: Prisma.DonationAuditLogWhereInput = {};

  // A SYSTEM_ADMIN works across offices; everyone else sees their own.
  if (user.role !== "SYSTEM_ADMIN") {
    where.officeId = user.officeId;
  }

  const action = searchParams.get("action");
  if (action && ACTIONS.has(action)) {
    where.action = action;
  }

  const fundraiserId = searchParams.get("fundraiserId");
  if (fundraiserId) {
    where.fundraiserId = fundraiserId;
  }

  const actor = searchParams.get("actor")?.trim();
  if (actor) {
    where.OR = [
      { actorName: { contains: actor, mode: "insensitive" } },
      { actorEmail: { contains: actor, mode: "insensitive" } },
    ];
  }

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: new Date(from) } : {}),
      // `to` is a date, and people mean the whole of that day.
      ...(to ? { lt: new Date(new Date(to).getTime() + 86_400_000) } : {}),
    };
  }

  return where;
}

export type AuditEntryRow = Prisma.DonationAuditLogGetPayload<object>;

export type EnrichedEntry = AuditEntryRow & {
  fundraiserTitle: string | null;
  donorName: string | null;
  /** True when the donation itself is gone and only this record remains. */
  donationDeleted: boolean;
};

/**
 * Fills in the names the log deliberately does not store.
 *
 * The table has no relations on purpose, so a deleted donation's entry
 * outlives it. The cost is that titles and donor names are resolved here
 * instead — and for a donation that no longer exists, the name comes from
 * the entry's own snapshot.
 */
export async function enrichEntries(
  entries: AuditEntryRow[]
): Promise<EnrichedEntry[]> {
  if (entries.length === 0) return [];

  const fundraiserIds = [...new Set(entries.map((e) => e.fundraiserId))];
  const donationIds = [...new Set(entries.map((e) => e.donationId))];

  const [fundraisers, donations] = await Promise.all([
    prisma.fundraiser.findMany({
      where: { id: { in: fundraiserIds } },
      select: { id: true, title: true },
    }),
    prisma.donation.findMany({
      where: { id: { in: donationIds } },
      select: { id: true, donorName: true },
    }),
  ]);

  const titleById = new Map(fundraisers.map((f) => [f.id, f.title]));
  const donorById = new Map(donations.map((d) => [d.id, d.donorName]));

  return entries.map((entry) => {
    const snapshot = (entry.snapshot ?? null) as Record<
      string,
      unknown
    > | null;

    return {
      ...entry,
      fundraiserTitle: titleById.get(entry.fundraiserId) ?? null,
      donorName:
        donorById.get(entry.donationId) ??
        (typeof snapshot?.donorName === "string" ? snapshot.donorName : null),
      donationDeleted: !donorById.has(entry.donationId),
    };
  });
}
