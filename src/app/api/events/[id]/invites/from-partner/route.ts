import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess, requireOfficeAccessAll } from "@/lib/office-scope";
import { validateBody, inviteFromPartnerSchema } from "@/lib/validations";
import { handleApiError, badRequest } from "@/lib/api-error";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  const validation = await validateBody(request, inviteFromPartnerSchema);
  if (!validation.success) return validation.response;

  try {
    const { id: eventId } = await params;
    const scope = await requireOfficeAccess("event", eventId, "write");
    if (!scope.ok) return scope.response;
    const refs = await requireOfficeAccessAll([["partner", validation.data.partnerId]]);
    if (!refs.ok) return refs.response;
    const { partnerId, roleIds, rsvpStatus = "PENDING", meal = "Standard", dietary = [], ticketType = "Regular", seatingRequest, tableRequest, sponsoredSeats, seatsUsing } = validation.data;
    const rsvpDate = rsvpStatus !== "PENDING" ? new Date() : null;
    const sharedFields = { rsvpStatus, meal, dietary, ticketType, ...(seatingRequest ? { seatingRequest } : {}), ...(tableRequest ? { tableRequest } : {}), ...(rsvpDate ? { rsvpDate } : {}), ...(sponsoredSeats ? { sponsoredSeats } : {}) };

    // Get partner name for group field
    const partner = await prisma.partner.findUnique({
      where: { id: partnerId },
      select: { organizationName: true },
    });
    const group = partner?.organizationName || "";

    // Get partner roles, optionally filtered
    const where: Record<string, unknown> = { partnerId, peopleId: { not: null }, person: { status: "ACTIVE" } };
    if (roleIds && roleIds.length > 0) {
      where.id = { in: roleIds };
    }

    const roles = await prisma.partnerRole.findMany({
      where,
      select: { peopleId: true },
    });

    const peopleIds = [...new Set(
      roles
        .map((r) => r.peopleId)
        .filter((id): id is string => id !== null)
    )];

    let created = 0;
    let skipped = 0;

    if (peopleIds.length === 0 && !seatsUsing) {
      return badRequest("No people found for the selected partner/roles");
    }

    if (peopleIds.length > 0) {
      // Check for existing invites
      const existing = await prisma.eventInvite.findMany({
        where: { eventId, peopleId: { in: peopleIds } },
        select: { peopleId: true },
      });
      const existingIds = new Set(existing.map((e) => e.peopleId));
      const newIds = peopleIds.filter((pid) => !existingIds.has(pid));
      skipped = existingIds.size;

      if (newIds.length > 0) {
        const result = await prisma.eventInvite.createMany({
          data: newIds.map((peopleId) => ({ eventId, peopleId, group, ...sharedFields })),
          skipDuplicates: true,
        });
        created = result.count;
      }
    }

    // Add placeholder invites for remaining seats being used
    let placeholders = 0;
    if (seatsUsing && seatsUsing > peopleIds.length) {
      placeholders = seatsUsing - peopleIds.length;
      await prisma.eventInvite.createMany({
        data: Array.from({ length: placeholders }, () => ({
          eventId,
          peopleId: null,
          isPlaceholder: true,
          group,
          ticketType,
          ...(sponsoredSeats ? { sponsoredSeats } : {}),
        })),
      });
    }

    if (created === 0 && placeholders === 0 && skipped > 0) {
      return NextResponse.json({ created: 0, skipped, placeholders: 0 });
    }

    return NextResponse.json(
      { created, skipped, placeholders },
      { status: 201 }
    );
  } catch (error) {
    console.error("from-partner error:", error);
    return handleApiError(error);
  }
}
