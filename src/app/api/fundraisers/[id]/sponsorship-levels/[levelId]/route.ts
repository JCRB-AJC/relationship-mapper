import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess } from "@/lib/office-scope";
import { validateBody, updateSponsorshipLevelSchema } from "@/lib/validations";
import { handleApiError, notFound } from "@/lib/api-error";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; levelId: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  const validation = await validateBody(request, updateSponsorshipLevelSchema);
  if (!validation.success) return validation.response;

  try {
    const { id: fundraiserId, levelId } = await params;
    const scope = await requireOfficeAccess("fundraiser", fundraiserId, "write");
    if (!scope.ok) return scope.response;
    // Also confirm the level belongs to this fundraiser, so a level id from
    // another office cannot be paired with a fundraiser id from your own.
    const level = await prisma.sponsorshipLevel.findFirst({
      where: { id: levelId, fundraiserId },
    });
    if (!level) return notFound("Sponsorship level not found");

    const updated = await prisma.sponsorshipLevel.update({
      where: { id: levelId },
      data: validation.data,
    });
    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; levelId: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id: fundraiserId, levelId } = await params;
    const scope = await requireOfficeAccess("fundraiser", fundraiserId, "write");
    if (!scope.ok) return scope.response;
    const deleted = await prisma.sponsorshipLevel.deleteMany({
      where: { id: levelId, fundraiserId },
    });
    if (deleted.count === 0) return notFound("Sponsorship level not found");
    return NextResponse.json({ message: "Deleted" });
  } catch (error) {
    return handleApiError(error);
  }
}
