import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { handleApiError } from "@/lib/api-error";
import {
  buildAuditWhere,
  enrichEntries,
  type Viewer,
} from "@/lib/donation-audit-query";
import { toCsvRow, toCsvFile } from "@/lib/csv";
import {
  actionLabel,
  actorLabel,
  describeChanges,
  type FieldChange,
} from "@/lib/donation-audit-format";

/**
 * CSV of the donation change history (issue #76).
 *
 * Takes the same filter parameters as the history view and builds its `where`
 * clause with the same function, so the file contains exactly the rows the
 * table was showing. An export covering a different set than the screen above
 * it is the sort of discrepancy that only surfaces mid-reconciliation.
 *
 * Admin only and office-scoped, inherited from buildAuditWhere.
 */

/**
 * Enough for any reconciliation this app will see, and a guard against an
 * unfiltered export trying to build an unbounded string in memory.
 */
const MAX_ROWS = 10_000;

const HEADERS = [
  "Date",
  "Time",
  "Change",
  "Donor",
  "Fundraiser",
  "Amount",
  "Payment method",
  "QuickBooks status",
  "Changed by",
  "Email",
  "Automatic",
  "Donation still exists",
  "What changed",
  "Donation ID",
];

export async function GET(request: Request) {
  const authResult = await requireAdmin();
  if (!authResult.success) return authResult.response;

  try {
    const user = authResult.session.user as Viewer;
    const { searchParams } = new URL(request.url);
    const where = buildAuditWhere(searchParams, user);

    const entries = await prisma.donationAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: MAX_ROWS,
    });

    const enriched = await enrichEntries(entries);

    const rows = [toCsvRow(HEADERS)];

    for (const entry of enriched) {
      const when = entry.createdAt;
      rows.push(
        toCsvRow([
          when.toISOString().slice(0, 10),
          when.toISOString().slice(11, 19),
          actionLabel(entry.action),
          entry.donorName ?? "Unknown donor",
          entry.fundraiserTitle ?? "Unknown fundraiser",
          // A plain decimal rather than a currency string, so a spreadsheet
          // can total the column.
          entry.amount != null ? (entry.amount / 100).toFixed(2) : "",
          entry.paymentMethod ?? "",
          entry.qbSyncStatus ?? "",
          actorLabel(entry),
          entry.actorEmail ?? "",
          entry.actorType === "USER" ? "No" : "Yes",
          entry.donationDeleted ? "No" : "Yes",
          describeChanges(
            entry.action,
            entry.changes as Record<string, FieldChange> | null
          ).join("; "),
          entry.donationId,
        ])
      );
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `donation-history-${stamp}.csv`;

    return new Response(toCsvFile(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
