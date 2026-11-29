import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/api-auth";
import { requireOfficeAccess } from "@/lib/office-scope";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("person", id, "read");
    if (!scope.ok) return scope.response;

    const partnerRole = await prisma.partnerRole.findFirst({
      where: {
        peopleId: id,
        partner: {
          orgPeopleFlag: "P",
        },
      },
    });

    return NextResponse.json({ exists: !!partnerRole });
  } catch (error) {
    console.error("Failed to check individual partner:", error);
    return NextResponse.json(
      { error: "Failed to check individual partner" },
      { status: 500 }
    );
  }
}
