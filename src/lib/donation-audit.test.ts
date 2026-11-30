import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  diffDonation,
  recordDonationChange,
  type AuditClient,
} from "./donation-audit";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
import { auth } from "@/lib/auth";

type MockFn = ReturnType<typeof vi.fn>;

let created: Record<string, unknown>[];
let client: AuditClient;

beforeEach(() => {
  vi.clearAllMocks();
  created = [];
  client = {
    donationAuditLog: {
      create: vi.fn(({ data }) => {
        created.push(data);
        return Promise.resolve(data);
      }),
    },
  };
  (auth as unknown as MockFn).mockResolvedValue({
    user: { id: "user-1", email: "barry@kaseff.com", name: "Barry Kaseff" },
  });
});

const BASE = {
  id: "d1",
  amount: 25000,
  donorName: "Pat Example",
  peopleId: "p1",
  paymentMethod: "stripe",
  qbSyncStatus: "NOT_SYNCED",
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
};

describe("diffDonation", () => {
  it("reports only the fields that changed", () => {
    const changes = diffDonation(BASE, { ...BASE, amount: 50000 });

    expect(changes).toEqual({ amount: { from: 25000, to: 50000 } });
  });

  it("returns null when nothing changed, so a no-op save writes no history", () => {
    expect(diffDonation(BASE, { ...BASE })).toBeNull();
  });

  it("ignores id and the bookkeeping timestamps", () => {
    const changes = diffDonation(BASE, {
      ...BASE,
      id: "different",
      updatedAt: new Date("2026-06-01"),
    });

    expect(changes).toBeNull();
  });

  it("treats a partial update as touching only the fields it mentions", () => {
    const changes = diffDonation(BASE, { amount: 30000 });

    expect(changes).toEqual({ amount: { from: 25000, to: 30000 } });
  });

  it("does not report a Date and its ISO string as a change", () => {
    const when = new Date("2026-03-03T10:00:00.000Z");
    const changes = diffDonation(
      { donatedAt: when },
      { donatedAt: when.toISOString() }
    );

    expect(changes).toBeNull();
  });

  it("does not invent changes when the before record is only a partial row", () => {
    // What actually happened: a caller selected a handful of columns for
    // `before` and passed the full row as `after`. Every unselected field was
    // reported as "null -> value", so a refund looked like it had set the
    // donor's email and linked a person. The Stripe refund path did this.
    const partialBefore = { id: "d1", amount: 25000, notes: null };
    const fullAfter = { ...BASE, amount: 20000, notes: "Refunded $50.00" };

    const changes = diffDonation(partialBefore, fullAfter);

    expect(changes).toEqual({
      amount: { from: 25000, to: 20000 },
      notes: { from: null, to: "Refunded $50.00" },
    });
    expect(changes).not.toHaveProperty("donorName");
    expect(changes).not.toHaveProperty("peopleId");
  });

  it("records a donor being re-attributed to a different person", () => {
    const changes = diffDonation(BASE, { ...BASE, peopleId: "p2" });

    expect(changes).toEqual({ peopleId: { from: "p1", to: "p2" } });
  });
});

describe("recordDonationChange", () => {
  const ids = { donationId: "d1", fundraiserId: "f1", officeId: "o1" };

  it("stores the resulting record when a donation is created", async () => {
    await recordDonationChange(client, {
      action: "CREATED",
      actor: { type: "USER" },
      ...ids,
      after: BASE,
    });

    expect(created[0].action).toBe("CREATED");
    expect(created[0].snapshot).toMatchObject({ amount: 25000 });
    expect(created[0].changes).toBeUndefined();
  });

  it("stores before and after for an edit", async () => {
    await recordDonationChange(client, {
      action: "UPDATED",
      actor: { type: "USER" },
      ...ids,
      before: BASE,
      after: { ...BASE, amount: 40000 },
    });

    expect(created[0].changes).toEqual({ amount: { from: 25000, to: 40000 } });
  });

  // The entry that matters most: after this, the donation row is gone.
  it("keeps the entire prior record when a donation is deleted", async () => {
    await recordDonationChange(client, {
      action: "DELETED",
      actor: { type: "USER" },
      ...ids,
      before: BASE,
    });

    const entry = created[0];
    expect(entry.action).toBe("DELETED");
    expect(entry.snapshot).toMatchObject({
      amount: 25000,
      donorName: "Pat Example",
      peopleId: "p1",
      paymentMethod: "stripe",
    });
  });

  it("names the signed-in user, and keeps the email so it survives the account", async () => {
    await recordDonationChange(client, {
      action: "UPDATED",
      actor: { type: "USER" },
      ...ids,
      before: BASE,
      after: { ...BASE, amount: 1 },
    });

    expect(created[0]).toMatchObject({
      actorType: "USER",
      actorId: "user-1",
      actorEmail: "barry@kaseff.com",
      actorName: "Barry Kaseff",
    });
  });

  it("attributes webhook-created donations without consulting the session", async () => {
    await recordDonationChange(client, {
      action: "CREATED",
      actor: { type: "STRIPE_WEBHOOK", label: "Stripe webhook" },
      ...ids,
      after: BASE,
    });

    expect(created[0]).toMatchObject({
      actorType: "STRIPE_WEBHOOK",
      actorId: null,
      actorName: "Stripe webhook",
    });
    expect(auth).not.toHaveBeenCalled();
  });

  it("denormalises amount, payment method and QB state so the log reads on its own", async () => {
    await recordDonationChange(client, {
      action: "DELETED",
      actor: { type: "USER" },
      ...ids,
      before: { ...BASE, qbSyncStatus: "SYNCED" },
    });

    expect(created[0]).toMatchObject({
      amount: 25000,
      paymentMethod: "stripe",
      qbSyncStatus: "SYNCED",
    });
  });

  it("fails closed: if the history cannot be written, the caller fails too", async () => {
    const failing: AuditClient = {
      donationAuditLog: {
        create: vi.fn(() => Promise.reject(new Error("db down"))),
      },
    };

    await expect(
      recordDonationChange(failing, {
        action: "DELETED",
        actor: { type: "USER" },
        ...ids,
        before: BASE,
      })
    ).rejects.toThrow("db down");
  });
});
