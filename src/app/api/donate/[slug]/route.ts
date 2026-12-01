import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, notFound, badRequest } from "@/lib/api-error";
import { liveIntegrationsAllowed } from "@/lib/integration-credentials";
import {
  createCheckoutSession,
  createSubscriptionCheckoutSession,
} from "@/lib/stripe";

// GET: Public fundraiser info (no auth)
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const fundraiser = await prisma.fundraiser.findUnique({
      where: { slug },
      select: {
        id: true,
        title: true,
        description: true,
        goalAmount: true,
        currentAmount: true,
        presetAmounts: true,
        slug: true,
        isActive: true,
        startDate: true,
        endDate: true,
        stripeProductId: true,
        officeId: true,
        sponsorshipLevels: {
          select: { id: true, name: true, amount: true, seats: true, description: true, displayOrder: true },
          orderBy: [{ displayOrder: "asc" }, { amount: "desc" }],
        },
      },
    });

    if (!fundraiser || !fundraiser.isActive) {
      return notFound("Fundraiser not found or inactive");
    }

    return NextResponse.json(fundraiser);
  } catch (error) {
    return handleApiError(error);
  }
}

// POST: Create Stripe Checkout session (no auth)
export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const body = await request.json();
    const {
      amount,
      donorName,
      donorEmail,
      isRecurring,
      recurringInterval,
      tributeType,
      tributeName,
      isAnonymous,
      sponsorshipLevelId,
      levelName,
    } = body;

    if (!amount || typeof amount !== "number" || amount < 100) {
      return badRequest("Minimum donation is $1.00");
    }

    const fundraiser = await prisma.fundraiser.findUnique({
      where: { slug },
      select: {
        id: true,
        title: true,
        isActive: true,
        stripeProductId: true,
        officeId: true,
      },
    });

    if (!fundraiser || !fundraiser.isActive) {
      return notFound("Fundraiser not found or inactive");
    }

    // sponsorshipLevelId comes from a public request body, so confirm it
    // belongs to this fundraiser rather than to some other campaign.
    if (sponsorshipLevelId) {
      const level = await prisma.sponsorshipLevel.findFirst({
        where: { id: sponsorshipLevelId, fundraiserId: fundraiser.id },
        select: { id: true },
      });
      if (!level) return badRequest("Invalid sponsorship level");
    }

    // Check for connected Stripe account. On a copy of the app the cloned row
    // names the real connected account, which would route a test donation to
    // the live Stripe account, so it is ignored here.
    const integration = liveIntegrationsAllowed("Stripe")
      ? await prisma.integrationToken.findUnique({
          where: {
            officeId_provider: {
              officeId: fundraiser.officeId,
              provider: "stripe",
            },
          },
          select: { providerAccountId: true },
        })
      : null;

    const connectedAccountId = integration?.providerAccountId || undefined;

    let session;
    if (isRecurring && recurringInterval) {
      session = await createSubscriptionCheckoutSession({
        fundraiserId: fundraiser.id,
        fundraiserTitle: fundraiser.title,
        amount,
        interval: recurringInterval === "year" ? "year" : "month",
        donorEmail,
        donorName,
        slug,
        tributeType,
        tributeName,
        isAnonymous,
        sponsorshipLevelId,
        levelName,
        stripeProductId: fundraiser.stripeProductId || undefined,
        connectedAccountId,
      });

      // Save product ID for reuse if newly created
      if (!fundraiser.stripeProductId && session.subscription) {
        const lineItems = session.line_items?.data;
        if (lineItems?.[0]?.price?.product) {
          await prisma.fundraiser.update({
            where: { id: fundraiser.id },
            data: { stripeProductId: lineItems[0].price.product as string },
          });
        }
      }
    } else {
      session = await createCheckoutSession({
        fundraiserId: fundraiser.id,
        fundraiserTitle: fundraiser.title,
        amount,
        donorEmail,
        donorName,
        slug,
        tributeType,
        tributeName,
        isAnonymous,
        sponsorshipLevelId,
        levelName,
        connectedAccountId,
      });
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    return handleApiError(error);
  }
}
