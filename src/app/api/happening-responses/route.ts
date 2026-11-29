import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccessAll } from "@/lib/office-scope";
import { validateBody, createHappeningResponseSchema } from "@/lib/validations";
import { handleApiError } from "@/lib/api-error";

export async function GET() {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    // This listed every office's responses with the full person record
    // attached (address, phone, emails). Happenings are shared, but the people
    // who responded are not, so scope on the person's office. Matches the
    // policy middleware already applies to the /api/happenings endpoints.
    const user = authResult.session.user as { role: string; officeId: string };
    const where =
      user.role === "SYSTEM_ADMIN"
        ? {}
        : { person: { officeId: user.officeId } };

    const happeningResponses = await prisma.happeningResponse.findMany({
      where,
      include: {
        person: true,
        happening: true,
      },
    });
    return NextResponse.json(happeningResponses);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  const validation = await validateBody(request, createHappeningResponseSchema);
  if (!validation.success) return validation.response;

  try {
    const data = validation.data;
    // happeningId is not checked: Happening has no officeId and is shared.
    const refs = await requireOfficeAccessAll([["person", data.peopleId]]);
    if (!refs.ok) return refs.response;
    const happeningResponse = await prisma.happeningResponse.create({
      data: {
        peopleId: data.peopleId,
        happeningId: data.happeningId,
        responseDate: data.responseDate ? new Date(data.responseDate) : null,
        responseTime: data.responseTime,
        responseNotes: data.responseNotes,
        isPublic: data.isPublic ?? true,
        platform: data.platform,
        platformLink: data.platformLink,
      },
    });
    return NextResponse.json(happeningResponse, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
