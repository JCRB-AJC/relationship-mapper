import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { handleApiError } from "@/lib/api-error";
import {
  buildAuditWhere,
  enrichEntries,
  type Viewer,
} from "@/lib/donation-audit-query";

/**
 * Reads the donation change history (issue #76).
 *
 * Admin only, and scoped to the caller's office unless they are a
 * SYSTEM_ADMIN — the log contains donor names, amounts and email addresses,
 * so it follows the same office boundary as the donations themselves. Both
 * of those rules live in buildAuditWhere, shared with the CSV export so the
 * two cannot disagree about what a filter means.
 *
 * Read-only by construction: there is no POST, PUT or DELETE here, and
 * nothing anywhere else writes to this table except recordDonationChange.
 */

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export async function GET(request: Request) {
  const authResult = await requireAdmin();
  if (!authResult.success) return authResult.response;

  try {
    const user = authResult.session.user as Viewer;
    const { searchParams } = new URL(request.url);
    const where = buildAuditWhere(searchParams, user);

    const limit = Math.min(
      Number(searchParams.get("limit")) || PAGE_SIZE,
      MAX_PAGE_SIZE
    );
    const offset = Math.max(Number(searchParams.get("offset")) || 0, 0);

    const [entries, total] = await Promise.all([
      prisma.donationAuditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.donationAuditLog.count({ where }),
    ]);

    return NextResponse.json({
      entries: await enrichEntries(entries),
      total,
      hasMore: offset + entries.length < total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
