import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess, requireOfficeAccessAll } from "@/lib/office-scope";
import { handleApiError } from "@/lib/api-error";
import { validateBody, updatePartnerRoleSchema } from "@/lib/validations";

// DELETE /api/partner-roles/[id] — delete a partner role
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("partnerRole", id, "write");
    if (!scope.ok) return scope.response;
    await prisma.partnerRole.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/partner-roles/[id] — update a partner role (e.g. remove/reassign person)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("partnerRole", id, "write");
    if (!scope.ok) return scope.response;

    const validation = await validateBody(request, updatePartnerRoleSchema);
    if (!validation.success) return validation.response;
    const body = validation.data;

    // Only ids being newly attached are checked. Resending an id the record
    // already holds is not an attach, and rejecting it would make the record
    // permanently uneditable if an admin later moved that tag or user to
    // another office.
    const currentRole = await prisma.partnerRole.findUnique({
      where: { id },
      select: { peopleId: true, tags: { select: { tagId: true } } },
    });
    const alreadyTagged = new Set((currentRole?.tags ?? []).map((t) => t.tagId));

    const refs = await requireOfficeAccessAll([
      ["person", body.peopleId === currentRole?.peopleId ? null : body.peopleId],
      ["tag", (body.tagIds ?? []).filter((t) => !alreadyTagged.has(t))],
    ]);
    if (!refs.ok) return refs.response;

    const personChanging = body.peopleId !== undefined;

    if (personChanging) {
      const current = await prisma.partnerRole.findUnique({ where: { id } });
      const oldPersonId = current?.peopleId;
      const newPersonId = body.peopleId === null ? null : body.peopleId;

      if (oldPersonId && oldPersonId !== newPersonId) {
        // Person is being removed or replaced — detach relationships from this
        // role (they persist as person-to-person) and delete connections
        await prisma.relationship.updateMany({
          where: { partnerRoleId: id },
          data: { partnerRoleId: null },
        });
        await prisma.connection.deleteMany({ where: { partnerRoleId: id } });

        // Close the active RoleAssignment for the outgoing person
        const activeAssignment = await prisma.roleAssignment.findFirst({
          where: { partnerRoleId: id, peopleId: oldPersonId, endDate: null },
          orderBy: { createdAt: "desc" },
        });
        if (activeAssignment) {
          await prisma.roleAssignment.update({
            where: { id: activeAssignment.id },
            data: { endDate: body.endDate ? new Date(body.endDate) : new Date() },
          });
        }
      }

      // Create a new RoleAssignment for the incoming person
      if (newPersonId && newPersonId !== oldPersonId) {
        await prisma.roleAssignment.create({
          data: {
            partnerRoleId: id,
            peopleId: newPersonId,
            startDate: body.startDate ? new Date(body.startDate) : null,
          },
        });
      }
    }

    const role = await prisma.partnerRole.update({
      where: { id },
      data: {
        ...(body.peopleId !== undefined
          ? { peopleId: body.peopleId === null ? null : body.peopleId }
          : {}),
        ...(body.roleDescription !== undefined
          ? { roleDescription: body.roleDescription }
          : {}),
      },
    });

    // Handle tag associations
    if (body.tagIds !== undefined) {
      await prisma.partnerRoleTag.deleteMany({ where: { partnerRoleId: id } });
      if (body.tagIds.length > 0) {
        await prisma.partnerRoleTag.createMany({
          data: body.tagIds.map((tagId: string) => ({ partnerRoleId: id, tagId })),
          skipDuplicates: true,
        });
      }
    }

    return NextResponse.json(role);
  } catch (error) {
    return handleApiError(error);
  }
}
