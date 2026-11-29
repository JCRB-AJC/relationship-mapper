import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireOfficeAccess } from "./office-scope";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    people: { findUnique: vi.fn() },
    partner: { findUnique: vi.fn() },
    fundraiser: { findUnique: vi.fn() },
    event: { findUnique: vi.fn() },
    partnerRole: { findUnique: vi.fn() },
    relationship: { findUnique: vi.fn() },
    connection: { findUnique: vi.fn() },
    happeningResponse: { findUnique: vi.fn() },
    donation: { findUnique: vi.fn() },
    eventInvite: { findUnique: vi.fn() },
    office: { findUnique: vi.fn() },
  },
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";

type MockFn = ReturnType<typeof vi.fn>;

const OWN_OFFICE = "office-own";
const OTHER_OFFICE = "office-other";

function signedInAs(role: string, officeId: string | null = OWN_OFFICE) {
  (auth as unknown as MockFn).mockResolvedValue({
    user: { id: "user-1", role, officeId },
  });
}

function viewingAllOffices(viewAll: boolean) {
  (cookies as unknown as MockFn).mockResolvedValue({
    get: (name: string) =>
      name === "viewAllOffices" && viewAll ? { value: "true" } : undefined,
  });
}

/** Neither office siloed unless a test says otherwise. */
function siloed(ownSiloed: boolean, otherSiloed: boolean) {
  (prisma.office.findUnique as unknown as MockFn).mockImplementation(
    ({ where }: { where: { id: string } }) =>
      Promise.resolve({
        isSiloed: where.id === OWN_OFFICE ? ownSiloed : otherSiloed,
      })
  );
}

function status(result: Awaited<ReturnType<typeof requireOfficeAccess>>) {
  return result.ok ? null : result.response.status;
}

beforeEach(() => {
  vi.clearAllMocks();
  signedInAs("OFFICE_USER");
  viewingAllOffices(false);
  siloed(false, false);
});

describe("requireOfficeAccess", () => {
  it("rejects a signed-out caller with 401", async () => {
    (auth as unknown as MockFn).mockResolvedValue(null);

    const result = await requireOfficeAccess("fundraiser", "f1", "read");

    expect(status(result)).toBe(401);
  });

  it("returns 404 when the record does not exist", async () => {
    (prisma.fundraiser.findUnique as unknown as MockFn).mockResolvedValue(null);

    const result = await requireOfficeAccess("fundraiser", "missing", "read");

    expect(status(result)).toBe(404);
  });

  it("allows a record in the user's own office", async () => {
    (prisma.fundraiser.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OWN_OFFICE,
    });

    const result = await requireOfficeAccess("fundraiser", "f1", "write");

    expect(result.ok).toBe(true);
  });

  it("lets a SYSTEM_ADMIN reach another office", async () => {
    signedInAs("SYSTEM_ADMIN");
    (prisma.fundraiser.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("fundraiser", "f1", "write");

    expect(result.ok).toBe(true);
  });

  // ── The donation-confidentiality case this module exists for ──────────────

  it("hides another office's donation even in All Offices view", async () => {
    viewingAllOffices(true);
    (prisma.donation.findUnique as unknown as MockFn).mockResolvedValue({
      fundraiser: { officeId: OTHER_OFFICE },
    });

    const result = await requireOfficeAccess("donation", "d1", "read");

    expect(status(result)).toBe(404);
  });

  it("hides another office's fundraiser even in All Offices view", async () => {
    viewingAllOffices(true);
    (prisma.fundraiser.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("fundraiser", "f1", "read");

    expect(status(result)).toBe(404);
  });

  it("hides another office's event even in All Offices view", async () => {
    viewingAllOffices(true);
    (prisma.event.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("event", "e1", "read");

    expect(status(result)).toBe(404);
  });

  // ── Writes never cross an office boundary ─────────────────────────────────

  it("blocks a cross-office write even for a shared resource in All Offices view", async () => {
    viewingAllOffices(true);
    (prisma.partner.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("partner", "p1", "write");

    expect(status(result)).toBe(404);
  });

  it("blocks a cross-office write when the cookie is absent, which is the bypass middleware missed", async () => {
    viewingAllOffices(false);
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("person", "pe1", "write");

    expect(status(result)).toBe(404);
  });

  // ── Shared reads across non-siloed offices stay working ───────────────────

  it("allows reading another non-siloed office's person in All Offices view", async () => {
    viewingAllOffices(true);
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("person", "pe1", "read");

    expect(result.ok).toBe(true);
  });

  it("denies the same read when not in All Offices view", async () => {
    viewingAllOffices(false);
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("person", "pe1", "read");

    expect(status(result)).toBe(404);
  });

  it("denies the read when the user's own office is siloed", async () => {
    viewingAllOffices(true);
    siloed(true, false);
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("person", "pe1", "read");

    expect(status(result)).toBe(404);
  });

  it("denies the read when the record's office is siloed", async () => {
    viewingAllOffices(true);
    siloed(false, true);
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("person", "pe1", "read");

    expect(status(result)).toBe(404);
  });

  // ── Indirect office resolution ────────────────────────────────────────────

  it("resolves a relationship's office through its person", async () => {
    (prisma.relationship.findUnique as unknown as MockFn).mockResolvedValue({
      person: { officeId: OWN_OFFICE },
    });

    const result = await requireOfficeAccess("relationship", "r1", "write");

    expect(result.ok).toBe(true);
  });

  it("resolves a partner role's office through its partner", async () => {
    (prisma.partnerRole.findUnique as unknown as MockFn).mockResolvedValue({
      partner: { officeId: OTHER_OFFICE },
    });

    const result = await requireOfficeAccess("partnerRole", "pr1", "write");

    expect(status(result)).toBe(404);
  });

  it("resolves an event invite's office through its event", async () => {
    (prisma.eventInvite.findUnique as unknown as MockFn).mockResolvedValue({
      event: { officeId: OTHER_OFFICE },
    });

    const result = await requireOfficeAccess("eventInvite", "i1", "write");

    expect(status(result)).toBe(404);
  });

  it("treats a dangling relation as a missing record rather than granting access", async () => {
    (prisma.connection.findUnique as unknown as MockFn).mockResolvedValue({
      person: null,
    });

    const result = await requireOfficeAccess("connection", "c1", "read");

    expect(status(result)).toBe(404);
  });
});
