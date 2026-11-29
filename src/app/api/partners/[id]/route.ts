import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess, requireOfficeAccessAll } from "@/lib/office-scope";
import { validateBody, updatePartnerSchema } from "@/lib/validations";
import { handleApiError, notFound } from "@/lib/api-error";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("partner", id, "read");
    if (!scope.ok) return scope.response;
    const partner = await prisma.partner.findUnique({
      where: { id },
      include: {
        organizationType: true,
        tags: {
          include: { tag: true },
        },
        partnerRoles: {
          include: {
            person: true,
            relationships: true,
            connections: true,
            tags: {
              include: { tag: true },
            },
          },
        },
      },
    });
    if (!partner) {
      return notFound("Partner not found");
    }
    return NextResponse.json(partner);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  const validation = await validateBody(request, updatePartnerSchema);
  if (!validation.success) return validation.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("partner", id, "write");
    if (!scope.ok) return scope.response;
    const data = validation.data;
    // Only ids being newly attached are checked. Resending an id the record
    // already holds is not an attach, and rejecting it would make the record
    // permanently uneditable if an admin later moved that tag or user to
    // another office.
    const currentTags =
      data.tagIds === undefined
        ? []
        : await prisma.partnerTag.findMany({
            where: { partnerId: id },
            select: { tagId: true },
          });
    const alreadyTagged = new Set(currentTags.map((t) => t.tagId));

    const refs = await requireOfficeAccessAll([
      ["tag", (data.tagIds ?? []).filter((t) => !alreadyTagged.has(t))],
    ]);
    if (!refs.ok) return refs.response;
    const partner = await prisma.partner.update({
      where: { id },
      data: {
        orgPeopleFlag: data.orgPeopleFlag,
        organizationName: data.organizationName,
        listedAs: data.listedAs !== undefined ? (data.listedAs || null) : undefined,
        organizationType: data.organizationTypeId
          ? { connect: { id: data.organizationTypeId } }
          : { disconnect: true },
        address: data.address,
        city: data.city,
        state: data.state,
        zip: data.zip,
        phoneNumber: data.phoneNumber,
        email: data.email || null,
        website: data.website || null,
        ...(data.priority !== undefined ? { priority: data.priority ?? 5 } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });

    // Handle tag associations
    if (data.tagIds !== undefined) {
      await prisma.partnerTag.deleteMany({ where: { partnerId: id } });
      if (data.tagIds.length > 0) {
        await prisma.partnerTag.createMany({
          data: data.tagIds.map((tagId) => ({ partnerId: id, tagId })),
          skipDuplicates: true,
        });
      }
    }

    return NextResponse.json(partner);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("partner", id, "write");
    if (!scope.ok) return scope.response;
    await prisma.partner.delete({ where: { id } });
    return NextResponse.json({ message: "Partner deleted" });
  } catch (error) {
    return handleApiError(error);
  }
}
