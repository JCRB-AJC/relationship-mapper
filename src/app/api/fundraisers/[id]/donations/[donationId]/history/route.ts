import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireNonConnector } from "@/lib/api-auth";
import { requireOfficeAccess } from "@/lib/office-scope";
import { handleApiError } from "@/lib/api-error";

/**
 * One donation's change history (issue #76) — the History button on the
 * Donations tab.
 *
 * Open to anyone who can read donations, not to admins only. Someone looking
 * at a donation can already see its donor, amount and date, so showing who
 * changed those tells them nothing new about the donor. The office-wide list
 * and the CSV export stay admin-only under /api/audit/donations: a download
 * of every donor and amount an office has ever touched is a different thing
 * from the one record in front of you.
 *
 * Read-only by construction — no write method here, and restoring a deleted
 * donation stays admin-only in Settings.
 *
 * Entries are returned unenriched. The office-wide view has to resolve donor
 * names and fundraiser titles because its rows come from everywhere; here the
 * caller already has that context from the row they clicked.
 */

const MAX_ENTRIES = 100;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; donationId: string }> }
) {
  const authResult = await requireNonConnector();
  if (!authResult.success) return authResult.response;

  try {
    const { donationId } = await params;

    // Scoped on the donation, not the fundraiser in the URL: otherwise a user
    // could pair their own fundraiser's id with another office's donation id.
    // Crossing an office boundary returns 404, not 403 — a 403 would confirm
    // the donation exists.
    const scope = await requireOfficeAccess("donation", donationId, "read");
    if (!scope.ok) return scope.response;

    const entries = await prisma.donationAuditLog.findMany({
      where: { donationId },
      orderBy: { createdAt: "desc" },
      take: MAX_ENTRIES,
    });

    return NextResponse.json({ entries });
  } catch (error) {
    return handleApiError(error);
  }
}
