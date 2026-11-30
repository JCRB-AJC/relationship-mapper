import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { handleApiError, notFound, badRequest, conflict } from "@/lib/api-error";
import { recordDonationChange } from "@/lib/donation-audit";
import { recalcFundraiserTotal } from "@/lib/fundraiser-total";
import {
  buildRestorePayload,
  resolveLinks,
  paymentReferences,
  OPTIONAL_LINKS,
  REFUSAL_MESSAGES,
  type Snapshot,
} from "@/lib/donation-restore";

/**
 * Rebuilds a deleted donation from the audit entry that recorded its removal.
 *
 * This is the alternative to soft-delete (issue #76). Nothing holds a foreign
 * key to Donation, so a deleted row can be recreated on its own — with its
 * original id, so the donation's existing history still refers to it.
 *
 * Admin only, and the entry must belong to the caller's office unless they
 * are a SYSTEM_ADMIN: the snapshot contains donor names, amounts and email
 * addresses, so it follows the same boundary as the donation did.
 *
 * Every refusal is explicit. The one thing this must never do is restore
 * something subtly wrong and leave the fundraiser total disagreeing with its
 * donations.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAdmin();
  if (!authResult.success) return authResult.response;

  try {
    const { id } = await params;
    const user = authResult.session.user as { role: string; officeId: string };

    const entry = await prisma.donationAuditLog.findUnique({ where: { id } });
    if (!entry) return notFound("History entry not found");

    if (user.role !== "SYSTEM_ADMIN" && entry.officeId !== user.officeId) {
      // Same 404 as a missing entry, so ids cannot be probed across offices.
      return notFound("History entry not found");
    }

    if (entry.action !== "DELETED") {
      return badRequest(REFUSAL_MESSAGES.NOT_A_DELETION);
    }

    const snapshot = entry.snapshot as Snapshot | null;
    if (!snapshot || Object.keys(snapshot).length === 0) {
      return badRequest(REFUSAL_MESSAGES.NO_SNAPSHOT);
    }

    const alreadyThere = await prisma.donation.findUnique({
      where: { id: entry.donationId },
      select: { id: true },
    });
    if (alreadyThere) return conflict(REFUSAL_MESSAGES.ALREADY_EXISTS);

    // The fundraiser cascades, so if it is gone there is nowhere to restore to.
    const fundraiser = await prisma.fundraiser.findUnique({
      where: { id: entry.fundraiserId },
      select: { id: true, title: true },
    });
    if (!fundraiser) return conflict(REFUSAL_MESSAGES.FUNDRAISER_GONE);

    // A re-imported payment would already hold these unique references.
    const refs = paymentReferences(snapshot);
    if (refs.stripePaymentId || refs.zeffyPaymentId) {
      const clash = await prisma.donation.findFirst({
        where: {
          OR: [
            ...(refs.stripePaymentId
              ? [{ stripePaymentId: refs.stripePaymentId }]
              : []),
            ...(refs.zeffyPaymentId
              ? [{ zeffyPaymentId: refs.zeffyPaymentId }]
              : []),
          ],
        },
        select: { id: true },
      });
      if (clash) return conflict(REFUSAL_MESSAGES.PAYMENT_ID_TAKEN);
    }

    // Optional links are SetNull in the schema, so a deleted person or level
    // is not an error — but the response says which came back unlinked.
    const linkIds = OPTIONAL_LINKS.map((f) => snapshot[f]).filter(
      (v): v is string => typeof v === "string" && v.length > 0
    );

    const [people, partners, levels] = await Promise.all([
      prisma.people.findMany({
        where: { id: { in: linkIds } },
        select: { id: true },
      }),
      prisma.partner.findMany({
        where: { id: { in: linkIds } },
        select: { id: true },
      }),
      prisma.sponsorshipLevel.findMany({
        where: { id: { in: linkIds } },
        select: { id: true },
      }),
    ]);

    const stillExists: Record<string, boolean> = {};
    for (const row of [...people, ...partners, ...levels]) {
      stillExists[row.id] = true;
    }

    const links = resolveLinks(snapshot, stillExists);
    const payload = buildRestorePayload(
      entry.donationId,
      entry.fundraiserId,
      snapshot,
      links
    );

    const restored = await prisma.$transaction(async (tx) => {
      const donation = await tx.donation.create({ data: payload });

      await recordDonationChange(tx, {
        action: "RESTORED",
        actor: { type: "USER" },
        donationId: donation.id,
        fundraiserId: donation.fundraiserId,
        officeId: entry.officeId,
        after: donation,
      });

      // The stored total is a sum over the donations, so it has to move with
      // the restored amount or it silently understates the campaign.
      await recalcFundraiserTotal(tx, donation.fundraiserId);

      return donation;
    });

    return NextResponse.json({
      donation: restored,
      fundraiserTitle: fundraiser.title,
      /** Links whose records no longer exist; restored unlinked. */
      droppedLinks: links.dropped,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
