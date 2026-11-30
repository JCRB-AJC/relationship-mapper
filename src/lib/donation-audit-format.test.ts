import { describe, it, expect } from "vitest";
import {
  ACTION_LABELS,
  ACTION_STYLES,
  actionLabel,
  actorLabel,
  describeChanges,
  fieldLabel,
  formatFieldValue,
  formatWhen,
} from "./donation-audit-format";

describe("fieldLabel", () => {
  it("names fields the way staff would, not the way the database does", () => {
    expect(fieldLabel("taxDeductibleAmount")).toBe("Tax deductible amount");
    expect(fieldLabel("peopleId")).toBe("Linked person");
    expect(fieldLabel("qbSyncStatus")).toBe("QuickBooks sync");
  });

  it("falls back to the raw name rather than hiding an unknown field", () => {
    expect(fieldLabel("somethingNew")).toBe("somethingNew");
  });
});

describe("formatFieldValue", () => {
  it("shows money as currency", () => {
    expect(formatFieldValue("amount", 40000)).toBe("$400.00");
    expect(formatFieldValue("taxDeductibleAmount", 2550)).toBe("$25.50");
  });

  it("does not treat a seat count as money", () => {
    expect(formatFieldValue("seatsUsed", 4)).toBe("4");
  });

  it("reads booleans as yes and no", () => {
    expect(formatFieldValue("isAnonymous", true)).toBe("Yes");
    expect(formatFieldValue("isRecurring", false)).toBe("No");
  });

  it("shows an empty value as a dash rather than the word null", () => {
    expect(formatFieldValue("notes", null)).toBe("—");
    expect(formatFieldValue("notes", undefined)).toBe("—");
    expect(formatFieldValue("notes", "")).toBe("—");
  });

  it("renders a stored timestamp as its UTC calendar date", () => {
    // Donation dates are UTC calendar dates throughout the app; rendering in
    // local time would show the previous day west of UTC.
    const result = formatFieldValue("donatedAt", "2026-06-06T00:00:00.000Z");

    expect(result).toContain("2026");
    expect(result).not.toContain("T00:00");
  });
});

describe("describeChanges", () => {
  it("reads as a before and after, one line per field", () => {
    const lines = describeChanges("UPDATED", {
      amount: { from: 25000, to: 40000 },
      seatsUsed: { from: 2, to: 4 },
    });

    expect(lines).toEqual([
      "Amount: $250.00 → $400.00",
      "Seats used: 2 → 4",
    ]);
  });

  it("shows the time when a timestamp moved only within the same day", () => {
    // Formatting both sides to a date alone made a real change read as
    // "Donation date: 6/6/2026 -> 6/6/2026", which looks like a spurious entry.
    const lines = describeChanges("UPDATED", {
      donatedAt: {
        from: "2026-06-06T16:26:10.000Z",
        to: "2026-06-06T00:00:00.000Z",
      },
    });

    expect(lines[0]).toContain("Donation date:");
    expect(lines[0]).toContain("UTC");
    expect(lines[0]).toMatch(/16:26:10/);
    expect(lines[0]).toMatch(/00:00:00/);
  });

  it("stays concise when a date change is visible without the time", () => {
    const lines = describeChanges("UPDATED", {
      donatedAt: {
        from: "2026-06-06T16:26:10.000Z",
        to: "2026-07-01T16:26:10.000Z",
      },
    });

    expect(lines[0]).not.toContain("UTC");
  });

  it("names payment references rather than showing the raw column", () => {
    const lines = describeChanges("UPDATED", {
      zeffyPaymentId: { from: null, to: "zfy_123" },
    });

    expect(lines[0]).toBe("Zeffy payment reference: — → zfy_123");
  });

  it("says something useful for entries that carry no field diff", () => {
    expect(describeChanges("DELETED", null)).toEqual([
      "Full record kept in this entry",
    ]);
    expect(describeChanges("CREATED", null)).toEqual(["Donation added"]);
    expect(describeChanges("RESTORED", null)).toEqual([
      "Donation restored from history",
    ]);
  });

  it("treats an empty change set as no diff, not as an empty list of fields", () => {
    expect(describeChanges("CREATED", {})).toEqual(["Donation added"]);
  });
});

describe("actionLabel", () => {
  it("uses plain words for every action", () => {
    expect(actionLabel("UPDATED")).toBe("Edited");
    expect(actionLabel("REATTRIBUTED")).toBe("Donor changed");
    expect(actionLabel("RESTORED")).toBe("Restored");
  });
});

describe("actorLabel", () => {
  it("names the person who made the change", () => {
    expect(
      actorLabel({
        actorType: "USER",
        actorName: "Barry Kaseff",
        actorEmail: "barry@kaseff.com",
      })
    ).toBe("Barry Kaseff");
  });

  it("falls back to the email when a name was never recorded", () => {
    expect(
      actorLabel({
        actorType: "USER",
        actorName: null,
        actorEmail: "barry@kaseff.com",
      })
    ).toBe("barry@kaseff.com");
  });

  it("names the system for automatic changes, never blaming a person", () => {
    expect(
      actorLabel({
        actorType: "STRIPE_WEBHOOK",
        actorName: "Stripe checkout",
        actorEmail: null,
      })
    ).toBe("Stripe checkout");

    expect(
      actorLabel({ actorType: "ZEFFY_SYNC", actorName: null, actorEmail: null })
    ).toBe("zeffy sync");
  });
});

describe("ACTION_STYLES", () => {
  it("has a badge colour for every action the log can record", () => {
    // A new action type with no colour falls back to grey, which reads as
    // "nothing notable happened" next to a red Deleted badge.
    const missing = Object.keys(ACTION_LABELS).filter(
      (action) => !(action in ACTION_STYLES)
    );

    expect(missing).toEqual([]);
  });
});

describe("formatWhen", () => {
  it("shows the date and the time, not just the date", () => {
    // Several changes to one donation in a single day is the normal case on
    // the per-donation history, so the date alone would not distinguish them.
    const shown = formatWhen("2026-11-30T15:04:00.000Z");

    expect(shown).toMatch(/\d/);
    expect(shown.split(" ").length).toBeGreaterThan(1);
  });
});
