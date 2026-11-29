import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireOfficeAccess, requireOfficeAccessAll } from "./office-scope";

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
    sponsorshipLevel: { findUnique: vi.fn() },
    tag: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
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

/** Accepts either result shape: the single-record check or the reference check. */
function status(result: { ok: true } | { ok: false; response: Response }) {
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

  it("resolves a tag's office directly", async () => {
    (prisma.tag.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("tag", "t1", "write");

    expect(status(result)).toBe(404);
  });

  it("resolves a user's office directly", async () => {
    (prisma.user.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccess("user", "u1", "write");

    expect(status(result)).toBe(404);
  });

  it("resolves a sponsorship level's office through its fundraiser", async () => {
    (prisma.sponsorshipLevel.findUnique as unknown as MockFn).mockResolvedValue({
      fundraiser: { officeId: OWN_OFFICE },
    });

    const result = await requireOfficeAccess("sponsorshipLevel", "s1", "write");

    expect(result.ok).toBe(true);
  });
});

describe("requireOfficeAccessAll", () => {
  it("skips null and undefined references without querying", async () => {
    const result = await requireOfficeAccessAll([
      ["person", null],
      ["partner", undefined],
      ["tag", []],
    ]);

    expect(result.ok).toBe(true);
    expect(prisma.people.findUnique).not.toHaveBeenCalled();
    expect(prisma.partner.findUnique).not.toHaveBeenCalled();
  });

  it("allows a body whose references are all in the caller's office", async () => {
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OWN_OFFICE,
    });
    (prisma.partnerRole.findUnique as unknown as MockFn).mockResolvedValue({
      partner: { officeId: OWN_OFFICE },
    });

    const result = await requireOfficeAccessAll([
      ["person", "pe1"],
      ["partnerRole", "pr1"],
    ]);

    expect(result.ok).toBe(true);
  });

  it("rejects the whole body when any one reference is another office's", async () => {
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OWN_OFFICE,
    });
    (prisma.partnerRole.findUnique as unknown as MockFn).mockResolvedValue({
      partner: { officeId: OTHER_OFFICE },
    });

    const result = await requireOfficeAccessAll([
      ["person", "pe1"],
      ["partnerRole", "pr1"],
    ]);

    expect(status(result)).toBe(404);
  });

  it("checks every element of an array reference such as tagIds", async () => {
    (prisma.tag.findUnique as unknown as MockFn).mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve({
          officeId: where.id === "bad" ? OTHER_OFFICE : OWN_OFFICE,
        })
    );

    const result = await requireOfficeAccessAll([
      ["tag", ["good", "bad"]],
    ]);

    expect(status(result)).toBe(404);
    expect(prisma.tag.findUnique).toHaveBeenCalledTimes(2);
  });

  it("defaults to write mode, so a shared resource is still refused across offices in All Offices view", async () => {
    viewingAllOffices(true);
    (prisma.people.findUnique as unknown as MockFn).mockResolvedValue({
      officeId: OTHER_OFFICE,
    });

    const result = await requireOfficeAccessAll([["person", "pe1"]]);

    expect(status(result)).toBe(404);
  });
});
