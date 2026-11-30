import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess } from "@/lib/office-scope";
import { handleApiError } from "@/lib/api-error";

/**
 * How many change entries each donation in a fundraiser has (issue #76).
 *
 * The Donations tab shows a History link only on rows that have something to
 * show. Donations entered before the audit log shipped have no entries and
 * never will — the history cannot be backfilled — so a link on every row
 * would promise something most rows cannot deliver.
 *
 * One grouped query for the whole table, rather than a count per row.
 */

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { id: fundraiserId } = await params;

    const scope = await requireOfficeAccess("fundraiser", fundraiserId, "read");
    if (!scope.ok) return scope.response;

    const grouped = await prisma.donationAuditLog.groupBy({
      by: ["donationId"],
      where: { fundraiserId },
      _count: { _all: true },
    });

    const counts: Record<string, number> = {};
    for (const row of grouped) {
      counts[row.donationId] = row._count._all;
    }

    return NextResponse.json({ counts });
  } catch (error) {
    return handleApiError(error);
  }
}
