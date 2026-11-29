import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess } from "@/lib/office-scope";
import { validateBody, updateEventSchema } from "@/lib/validations";
import { handleApiError, notFound } from "@/lib/api-error";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("event", id, "read");
    if (!scope.ok) return scope.response;
    const event = await prisma.event.findUnique({
      where: { id },
      include: {
        invites: {
          include: {
            person: {
              include: {
                partnerRoles: {
                  include: {
                    partner: {
                      include: {
                        organizationType: {
                          select: {
                            typeName: true,
                            officeColors: { select: { officeId: true, color: true } },
                          },
                        },
                      },
                    },
                  },
                },
                tags: {
                  include: { tag: { select: { id: true, name: true } } },
                },
                assignedTo: {
                  select: { id: true, firstName: true, lastName: true },
                },
                communicationMethod: { select: { name: true } },
              },
            },
          },
          orderBy: { createdAt: "asc" },
        },
        fundraisers: {
          select: {
            id: true,
            title: true,
            goalAmount: true,
            currentAmount: true,
            _count: { select: { donations: true } },
            donations: { select: { id: true, peopleId: true, approvalStatus: true, qbSyncStatus: true, isRecurring: true, amount: true, paymentMethod: true, seatsChangeNote: true, sponsoredSeats: true, seatsUsed: true, sponsorshipLevel: { select: { name: true } } } },
          },
          take: 1,
        },
      },
    });
    if (!event) return notFound("Event not found");
    return NextResponse.json(event);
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

  const validation = await validateBody(request, updateEventSchema);
  if (!validation.success) return validation.response;

  try {
    const { id } = await params;
    const scope = await requireOfficeAccess("event", id, "write");
    if (!scope.ok) return scope.response;
    const data = validation.data;
    const event = await prisma.event.update({
      where: { id },
      data: {
        title: data.title,
        description: data.description,
        eventDate: data.eventDate !== undefined
          ? (data.eventDate ? new Date(data.eventDate) : null)
          : undefined,
        eventTime: data.eventTime,
        location: data.location,
        trackSeating: data.trackSeating,
        trackMeals: data.trackMeals,
        ticketPrice: data.ticketPrice,
        mealCost: data.mealCost,
      },
    });
    return NextResponse.json(event);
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
    const scope = await requireOfficeAccess("event", id, "write");
    if (!scope.ok) return scope.response;
    await prisma.event.delete({ where: { id } });
    return NextResponse.json({ message: "Event deleted" });
  } catch (error) {
    return handleApiError(error);
  }
}
