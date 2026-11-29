import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccessAll } from "@/lib/office-scope";
import { validateBody, createPartnerRoleSchema } from "@/lib/validations";
import { handleApiError } from "@/lib/api-error";
import { getOfficeFilterFromRequest } from "@/lib/office-filter";

export async function GET(request: Request) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const officeFilter = await getOfficeFilterFromRequest(request);
    const partnerRoles = await prisma.partnerRole.findMany({
      where: {
        partner: officeFilter,
      },
      include: {
        partner: true,
        person: true,
      },
    });
    return NextResponse.json(partnerRoles);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  const validation = await validateBody(request, createPartnerRoleSchema);
  if (!validation.success) return validation.response;

  try {
    const data = validation.data;
    const refs = await requireOfficeAccessAll([
      ["partner", data.partnerId],
      ["person", data.peopleId],
      ["tag", data.tagIds],
    ]);
    if (!refs.ok) return refs.response;
    const partnerRole = await prisma.partnerRole.create({
      data: {
        partnerId: data.partnerId,
        roleDescription: data.roleDescription,
        peopleId: data.peopleId,
      },
    });

    // Create tag associations
    if (data.tagIds && data.tagIds.length > 0) {
      await prisma.partnerRoleTag.createMany({
        data: data.tagIds.map((tagId) => ({
          partnerRoleId: partnerRole.id,
          tagId,
        })),
        skipDuplicates: true,
      });
    }

    // Create a RoleAssignment record when a person is assigned during role creation
    if (data.peopleId) {
      await prisma.roleAssignment.create({
        data: {
          partnerRoleId: partnerRole.id,
          peopleId: data.peopleId,
          startDate: data.startDate ? new Date(data.startDate) : null,
        },
      });
    }

    return NextResponse.json(partnerRole, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
