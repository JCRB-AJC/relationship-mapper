import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { requireOfficeAccess, requireOfficeAccessAll } from "@/lib/office-scope";
import { recordDonationChange } from "@/lib/donation-audit";
import { validateBody, updateDonationApprovalSchema } from "@/lib/validations";
import { handleApiError, notFound, badRequest } from "@/lib/api-error";
import { matchDonationToPledge } from "@/lib/pledge-matching";

// Admin-only: approving a pending donation can also create a Person record,
// and it moves money from unconfirmed into the fundraiser's reported total.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; donationId: string }> }
) {
  const authResult = await requireAdmin();
  if (!authResult.success) return authResult.response;

  const validation = await validateBody(request, updateDonationApprovalSchema);
  if (!validation.success) return validation.response;

  try {
    const { donationId } = await params;
    const data = validation.data;

    // Without this the handler would approve another office's pending
    // donation and create a Person inside that office, since the office it
    // writes to is read from the donation rather than from the session.
    const scope = await requireOfficeAccess("donation", donationId, "write");
    if (!scope.ok) return scope.response;

    const refs = await requireOfficeAccessAll([["person", data.peopleId]]);
    if (!refs.ok) return refs.response;

    const donation = await prisma.donation.findUnique({
      where: { id: donationId },
      include: { fundraiser: { select: { officeId: true } } },
    });
    if (!donation) return notFound("Donation not found");
    if (donation.approvalStatus !== "PENDING") {
      return badRequest("Donation is not pending approval");
    }

    let peopleId = data.peopleId ?? null;

    // Create a new Person if requested
    if (data.createPerson && !peopleId) {
      const officeId = donation.fundraiser.officeId;
      const person = await prisma.people.create({
        data: {
          firstName: data.createPerson.firstName,
          lastName: data.createPerson.lastName,
          email1: data.createPerson.email ?? donation.donorEmail,
          officeId,
        },
      });
      peopleId = person.id;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const d = await tx.donation.update({
        where: { id: donationId },
        data: {
          approvalStatus: data.approvalStatus,
          peopleId,
        },
        include: {
          person: { select: { id: true, firstName: true, lastName: true } },
        },
      });
      await recordDonationChange(tx, {
        action: "APPROVED",
        actor: { type: "USER" },
        donationId,
        fundraiserId: d.fundraiserId,
        officeId: donation.fundraiser.officeId,
        before: donation,
        after: d,
      });
      return d;
    });

    if (updated.approvalStatus === "APPROVED") {
      await matchDonationToPledge({
        fundraiserId: updated.fundraiserId,
        donationAmount: updated.amount,
        peopleId: updated.peopleId,
        partnerId: updated.partnerId,
        authorId: authResult.session.user.id,
      });
    }

    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
