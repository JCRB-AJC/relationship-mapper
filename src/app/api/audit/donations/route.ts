import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/api-auth";
import { handleApiError } from "@/lib/api-error";
import type { Prisma } from "@prisma/client";

/**
 * Reads the donation change history (issue #76).
 *
 * Admin only, and scoped to the caller's office unless they are a
 * SYSTEM_ADMIN — the log contains donor names, amounts and email addresses,
 * so it follows the same office boundary as the donations themselves.
 *
 * Read-only by construction: there is no POST, PUT or DELETE here, and
 * nothing anywhere else writes to this table except recordDonationChange.
 */

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

const ACTIONS = new Set([
  "CREATED",
  "UPDATED",
  "DELETED",
  "APPROVED",
  "REATTRIBUTED",
  "RESTORED",
]);

export async function GET(request: Request) {
  const authResult = await requireAdmin();
  if (!authResult.success) return authResult.response;

  try {
    const user = authResult.session.user as { role: string; officeId: string };
    const { searchParams } = new URL(request.url);

    const where: Prisma.DonationAuditLogWhereInput = {};

    // A SYSTEM_ADMIN works across offices; everyone else sees their own.
    if (user.role !== "SYSTEM_ADMIN") {
      where.officeId = user.officeId;
    }

    const action = searchParams.get("action");
    if (action && ACTIONS.has(action)) {
      where.action = action;
    }

    const fundraiserId = searchParams.get("fundraiserId");
    if (fundraiserId) {
      where.fundraiserId = fundraiserId;
    }

    const actor = searchParams.get("actor")?.trim();
    if (actor) {
      where.OR = [
        { actorName: { contains: actor, mode: "insensitive" } },
        { actorEmail: { contains: actor, mode: "insensitive" } },
      ];
    }

    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (from || to) {
      where.createdAt = {
        ...(from ? { gte: new Date(from) } : {}),
        // `to` is a date, and people mean the whole of that day.
        ...(to ? { lt: new Date(new Date(to).getTime() + 86_400_000) } : {}),
      };
    }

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

    // The log deliberately has no relations, so titles and donor names are
    // resolved here instead. A donation that has since been deleted simply
    // has no row to find — its details come from the entry's own snapshot.
    const fundraiserIds = [...new Set(entries.map((e) => e.fundraiserId))];
    const donationIds = [...new Set(entries.map((e) => e.donationId))];

    const [fundraisers, donations] = await Promise.all([
      fundraiserIds.length
        ? prisma.fundraiser.findMany({
            where: { id: { in: fundraiserIds } },
            select: { id: true, title: true },
          })
        : [],
      donationIds.length
        ? prisma.donation.findMany({
            where: { id: { in: donationIds } },
            select: { id: true, donorName: true },
          })
        : [],
    ]);

    const titleById = new Map(fundraisers.map((f) => [f.id, f.title]));
    const donorById = new Map(donations.map((d) => [d.id, d.donorName]));

    return NextResponse.json({
      entries: entries.map((entry) => {
        const snapshot = (entry.snapshot ?? null) as Record<
          string,
          unknown
        > | null;

        return {
          ...entry,
          fundraiserTitle: titleById.get(entry.fundraiserId) ?? null,
          donorName:
            donorById.get(entry.donationId) ??
            (typeof snapshot?.donorName === "string"
              ? snapshot.donorName
              : null),
          /** True when the donation itself is gone and only this record remains. */
          donationDeleted: !donorById.has(entry.donationId),
        };
      }),
      total,
      hasMore: offset + entries.length < total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
