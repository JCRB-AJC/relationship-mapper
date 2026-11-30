import { describe, it, expect } from "vitest";
import {
  buildRestorePayload,
  resolveLinks,
  paymentReferences,
  REFUSAL_MESSAGES,
} from "./donation-restore";

/** A snapshot as recordDonationChange writes one: Dates already ISO strings. */
const SNAPSHOT = {
  id: "d1",
  fundraiserId: "f1",
  amount: 25000,
  donorName: "Pat Example",
  donorEmail: "pat@example.org",
  peopleId: "p1",
  partnerId: null,
  sponsorshipLevelId: "lvl1",
  sponsoredSeats: 2,
  assumedSeats: 2,
  seatsUsed: 2,
  seatsReleased: null,
  attendancePlan: "USING_SEATS",
  isAnonymous: false,
  paymentMethod: "zeffy",
  stripePaymentId: null,
  zeffyPaymentId: "zfy_123",
  stripeSubId: null,
  isRecurring: false,
  recurringInterval: null,
  tributeType: null,
  tributeName: null,
  isTaxDeductible: true,
  taxDeductibleAmount: null,
  notes: "Table sponsor",
  seatsChangeNote: null,
  calWrittenAt: "2026-06-10T00:00:00.000Z",
  calSentAt: null,
  approvalStatus: "AUTO_APPROVED",
  qbSyncStatus: "SYNCED",
  qbReceiptId: "qb-9",
  donatedAt: "2026-06-06T16:26:10.000Z",
  createdAt: "2026-06-06T16:26:11.000Z",
  updatedAt: "2026-06-20T09:00:00.000Z",
};

const ALL_PRESENT = { p1: true, lvl1: true };

describe("buildRestorePayload", () => {
  it("brings the donation back with its original id, so its history still points at it", () => {
    const links = resolveLinks(SNAPSHOT, ALL_PRESENT);

    const payload = buildRestorePayload("d1", "f1", SNAPSHOT, links);

    expect(payload.id).toBe("d1");
    expect(payload.fundraiserId).toBe("f1");
  });

  it("restores the money and the fields that describe it", () => {
    const payload = buildRestorePayload(
      "d1",
      "f1",
      SNAPSHOT,
      resolveLinks(SNAPSHOT, ALL_PRESENT)
    );

    expect(payload).toMatchObject({
      amount: 25000,
      paymentMethod: "zeffy",
      zeffyPaymentId: "zfy_123",
      isTaxDeductible: true,
      qbSyncStatus: "SYNCED",
      qbReceiptId: "qb-9",
      notes: "Table sponsor",
    });
  });

  it("turns the snapshot's ISO strings back into real dates", () => {
    const payload = buildRestorePayload(
      "d1",
      "f1",
      SNAPSHOT,
      resolveLinks(SNAPSHOT, ALL_PRESENT)
    );

    expect(payload.donatedAt).toBeInstanceOf(Date);
    expect((payload.donatedAt as Date).toISOString()).toBe(
      "2026-06-06T16:26:10.000Z"
    );
    expect((payload.createdAt as Date).toISOString()).toBe(
      "2026-06-06T16:26:11.000Z"
    );
    expect(payload.calWrittenAt).toBeInstanceOf(Date);
    expect(payload.calSentAt).toBeUndefined();
  });

  it("never leaves the amount undefined, since the fundraiser total sums it", () => {
    const withoutAmount = { ...SNAPSHOT, amount: undefined };

    const payload = buildRestorePayload("d1", "f1", withoutAmount, {
      present: {},
      dropped: [],
    });

    expect(payload.amount).toBe(0);
  });

  it("does not carry updatedAt over, leaving Prisma to stamp it", () => {
    const payload = buildRestorePayload(
      "d1",
      "f1",
      SNAPSHOT,
      resolveLinks(SNAPSHOT, ALL_PRESENT)
    );

    expect(payload).not.toHaveProperty("updatedAt");
  });
});

describe("resolveLinks", () => {
  it("reattaches links whose records still exist", () => {
    const links = resolveLinks(SNAPSHOT, ALL_PRESENT);

    expect(links.present).toEqual({ peopleId: "p1", sponsorshipLevelId: "lvl1" });
    expect(links.dropped).toEqual([]);
  });

  it("reports links whose records are gone instead of silently dropping them", () => {
    const links = resolveLinks(SNAPSHOT, { p1: false, lvl1: true });

    expect(links.present).toEqual({ sponsorshipLevelId: "lvl1" });
    expect(links.dropped).toEqual(["peopleId"]);
  });

  it("ignores links the donation never had", () => {
    const links = resolveLinks(SNAPSHOT, ALL_PRESENT);

    expect(links.present).not.toHaveProperty("partnerId");
    expect(links.dropped).not.toContain("partnerId");
  });

  it("leaves a dropped link out of the payload entirely, so it restores as null", () => {
    const links = resolveLinks(SNAPSHOT, { p1: false, lvl1: false });

    const payload = buildRestorePayload("d1", "f1", SNAPSHOT, links);

    expect(payload).not.toHaveProperty("peopleId");
    expect(payload).not.toHaveProperty("sponsorshipLevelId");
  });
});

describe("paymentReferences", () => {
  it("reports the references that must be free before restoring", () => {
    expect(paymentReferences(SNAPSHOT)).toEqual({ zeffyPaymentId: "zfy_123" });
  });

  it("reports nothing for a manually entered donation", () => {
    expect(
      paymentReferences({ ...SNAPSHOT, zeffyPaymentId: null })
    ).toEqual({});
  });
});

describe("refusal messages", () => {
  it("explains every refusal in plain language, with no jargon", () => {
    for (const [code, message] of Object.entries(REFUSAL_MESSAGES)) {
      expect(message.length).toBeGreaterThan(20);
      expect(message).not.toMatch(/null|undefined|FK|constraint violation/);
      expect(code).toMatch(/^[A-Z_]+$/);
    }
  });
});
