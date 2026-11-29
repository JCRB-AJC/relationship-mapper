import { cookies } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notFound, unauthorized } from "@/lib/api-error";

/**
 * Per-record office ownership checks for API routes.
 *
 * `getOfficeFilter()` in office-filter.ts supplies a `where` fragment for
 * *list* queries. This module covers the other half: routes that act on a
 * single record looked up by id. Without a check, a logged-in user who knows
 * a record's id can read or change it even when it belongs to another office,
 * because a bare `where: { id }` says nothing about ownership.
 *
 * Why this is not left to middleware: middleware decides cross-office access
 * from the `viewAllOffices` cookie, and the client controls that cookie. An
 * attacker simply omits it. Ownership therefore has to be established from the
 * session and the record itself, which is what this module does.
 *
 * Returns 404 rather than 403 on a cross-office record, so a caller probing
 * ids cannot tell "exists but belongs to another office" from "does not
 * exist".
 */

/** Resources whose office is resolved by this module. */
export type ScopedResource =
  | "person"
  | "partner"
  | "partnerRole"
  | "relationship"
  | "connection"
  | "fundraiser"
  | "donation"
  | "event"
  | "eventInvite"
  | "happeningResponse"
  | "sponsorshipLevel"
  | "tag"
  | "user";

export type AccessMode = "read" | "write";

/** A single record's check: when it succeeds, the owning office is known. */
export type OfficeAccessResult =
  | { ok: true; officeId: string }
  | { ok: false; response: Response };

/** A body-reference check: it proves access, but names no single record. */
export type ReferenceCheckResult =
  | { ok: true }
  | { ok: false; response: Response };

/**
 * Resources that non-siloed offices deliberately share with each other for
 * reading, matching the existing "All Offices" view for relationship data.
 *
 * Fundraisers, donations, events and happening responses are absent on
 * purpose: middleware already blocks those endpoints in cross-office mode, so
 * contribution figures stay within the office that owns them. Keeping that
 * list here means the server enforces the same policy the UI intends.
 */
const SHARED_FOR_READING: ReadonlySet<ScopedResource> = new Set([
  "person",
  "partner",
  "partnerRole",
  "relationship",
  "connection",
]);

/**
 * How to get from a record id to the office that owns it. Each returns the
 * owning officeId, or null when no such record exists.
 */
const OFFICE_RESOLVERS: Record<
  ScopedResource,
  (id: string) => Promise<string | null>
> = {
  person: async (id) =>
    (
      await prisma.people.findUnique({
        where: { id },
        select: { officeId: true },
      })
    )?.officeId ?? null,

  partner: async (id) =>
    (
      await prisma.partner.findUnique({
        where: { id },
        select: { officeId: true },
      })
    )?.officeId ?? null,

  fundraiser: async (id) =>
    (
      await prisma.fundraiser.findUnique({
        where: { id },
        select: { officeId: true },
      })
    )?.officeId ?? null,

  event: async (id) =>
    (
      await prisma.event.findUnique({
        where: { id },
        select: { officeId: true },
      })
    )?.officeId ?? null,

  partnerRole: async (id) =>
    (
      await prisma.partnerRole.findUnique({
        where: { id },
        select: { partner: { select: { officeId: true } } },
      })
    )?.partner?.officeId ?? null,

  relationship: async (id) =>
    (
      await prisma.relationship.findUnique({
        where: { id },
        select: { person: { select: { officeId: true } } },
      })
    )?.person?.officeId ?? null,

  connection: async (id) =>
    (
      await prisma.connection.findUnique({
        where: { id },
        select: { person: { select: { officeId: true } } },
      })
    )?.person?.officeId ?? null,

  happeningResponse: async (id) =>
    (
      await prisma.happeningResponse.findUnique({
        where: { id },
        select: { person: { select: { officeId: true } } },
      })
    )?.person?.officeId ?? null,

  donation: async (id) =>
    (
      await prisma.donation.findUnique({
        where: { id },
        select: { fundraiser: { select: { officeId: true } } },
      })
    )?.fundraiser?.officeId ?? null,

  eventInvite: async (id) =>
    (
      await prisma.eventInvite.findUnique({
        where: { id },
        select: { event: { select: { officeId: true } } },
      })
    )?.event?.officeId ?? null,

  sponsorshipLevel: async (id) =>
    (
      await prisma.sponsorshipLevel.findUnique({
        where: { id },
        select: { fundraiser: { select: { officeId: true } } },
      })
    )?.fundraiser?.officeId ?? null,

  tag: async (id) =>
    (
      await prisma.tag.findUnique({
        where: { id },
        select: { officeId: true },
      })
    )?.officeId ?? null,

  user: async (id) =>
    (
      await prisma.user.findUnique({
        where: { id },
        select: { officeId: true },
      })
    )?.officeId ?? null,
};

/**
 * Confirms the signed-in user may act on one record.
 *
 * - SYSTEM_ADMIN may act on anything.
 * - A record in the user's own office is always allowed.
 * - A record in another office is allowed only for a *read* of a shared
 *   resource, only when neither office is siloed, and only while the user is
 *   actually in "All Offices" view. Writes are never allowed across offices.
 *
 * Usage in a route handler:
 *
 *     const scope = await requireOfficeAccess("fundraiser", id, "write");
 *     if (!scope.ok) return scope.response;
 */
export async function requireOfficeAccess(
  resource: ScopedResource,
  id: string,
  mode: AccessMode
): Promise<OfficeAccessResult> {
  const session = await auth();
  if (!session?.user) return { ok: false, response: unauthorized() };

  const recordOfficeId = await OFFICE_RESOLVERS[resource](id);
  if (!recordOfficeId) return { ok: false, response: notFound() };

  // System admins operate across every office.
  if (session.user.role === "SYSTEM_ADMIN") {
    return { ok: true, officeId: recordOfficeId };
  }

  const userOfficeId = session.user.officeId;
  if (recordOfficeId === userOfficeId) {
    return { ok: true, officeId: recordOfficeId };
  }

  // Beyond this point the record belongs to a different office.

  // Writes never cross an office boundary.
  if (mode === "write") return { ok: false, response: notFound() };

  // Only some resources are shared for reading at all.
  if (!SHARED_FOR_READING.has(resource)) {
    return { ok: false, response: notFound() };
  }

  // A siloed office neither shares its records nor sees anyone else's.
  const [userOffice, recordOffice] = await Promise.all([
    prisma.office.findUnique({
      where: { id: userOfficeId },
      select: { isSiloed: true },
    }),
    prisma.office.findUnique({
      where: { id: recordOfficeId },
      select: { isSiloed: true },
    }),
  ]);

  if (userOffice?.isSiloed || recordOffice?.isSiloed) {
    return { ok: false, response: notFound() };
  }

  // Finally, the user must actually be in "All Offices" view. This cookie is
  // client-controlled, so it can only ever narrow access that the checks above
  // have already granted — never widen it.
  const cookieStore = await cookies();
  if (cookieStore.get("viewAllOffices")?.value !== "true") {
    return { ok: false, response: notFound() };
  }

  return { ok: true, officeId: recordOfficeId };
}

/** One reference from a request body: the resource, and the id(s) given for it. */
export type Reference = [
  ScopedResource,
  string | string[] | null | undefined,
];

/**
 * Confirms every reference in a request body points at a record the caller may
 * act on, before anything is created or linked.
 *
 * Without this, a create handler that accepts `peopleId` or `partnerId` will
 * happily attach a new record to another office's row: the handler only ever
 * validated that the id was a well-formed UUID, not whose it was.
 *
 * `null` and `undefined` entries are skipped, so optional body fields can be
 * passed straight through. Arrays are checked element by element, for fields
 * like `tagIds`.
 *
 * References default to "write" mode: attaching to a record is a write, and
 * writes never cross an office boundary. Pass "read" only where attaching to
 * a shared record is genuinely intended.
 *
 *     const refs = await requireOfficeAccessAll([
 *       ["person", data.peopleId],
 *       ["partnerRole", data.partnerRoleId],
 *       ["tag", data.tagIds],
 *     ]);
 *     if (!refs.ok) return refs.response;
 */
export async function requireOfficeAccessAll(
  refs: Reference[],
  mode: AccessMode = "write"
): Promise<ReferenceCheckResult> {
  for (const [resource, value] of refs) {
    if (value === null || value === undefined) continue;

    const ids = Array.isArray(value) ? value : [value];
    for (const id of ids) {
      if (!id) continue;
      const result = await requireOfficeAccess(resource, id, mode);
      if (!result.ok) return result;
    }
  }

  return { ok: true };
}
