import { describe, it, expect } from "vitest";
import { resolveDonatedAt } from "./donation-date";

const ZEFFY_TIMESTAMP = new Date("2026-06-06T16:26:10.000Z");

describe("resolveDonatedAt", () => {
  it("keeps the existing time of day when only a date is sent", () => {
    // The bug this exists for: editing an unrelated field sent "2026-06-06"
    // and wiped 16:26:10 to midnight.
    const result = resolveDonatedAt("2026-06-06", ZEFFY_TIMESTAMP);

    expect(result?.toISOString()).toBe("2026-06-06T16:26:10.000Z");
  });

  it("moves the date but keeps the time when the date is changed", () => {
    const result = resolveDonatedAt("2026-07-01", ZEFFY_TIMESTAMP);

    expect(result?.toISOString()).toBe("2026-07-01T16:26:10.000Z");
  });

  it("uses UTC midnight for a new donation with no existing timestamp", () => {
    expect(resolveDonatedAt("2026-06-06", null)?.toISOString()).toBe(
      "2026-06-06T00:00:00.000Z"
    );
    expect(resolveDonatedAt("2026-06-06")?.toISOString()).toBe(
      "2026-06-06T00:00:00.000Z"
    );
  });

  it("takes a full timestamp as given", () => {
    const result = resolveDonatedAt(
      "2026-06-06T09:15:00.000Z",
      ZEFFY_TIMESTAMP
    );

    expect(result?.toISOString()).toBe("2026-06-06T09:15:00.000Z");
  });

  it("returns null for empty input so the column is left alone", () => {
    expect(resolveDonatedAt(null)).toBeNull();
    expect(resolveDonatedAt(undefined)).toBeNull();
    expect(resolveDonatedAt("")).toBeNull();
  });

  it("keeps the UTC calendar date the form showed, not a local one", () => {
    // The form reads donatedAt.slice(0, 10) — the UTC date — so a round trip
    // with no edit must land on the same UTC date it displayed.
    const displayed = ZEFFY_TIMESTAMP.toISOString().slice(0, 10);

    const result = resolveDonatedAt(displayed, ZEFFY_TIMESTAMP);

    expect(result?.toISOString().slice(0, 10)).toBe(displayed);
  });

  it("preserves a time of day that falls either side of midnight UTC", () => {
    const lateEvening = new Date("2026-06-06T23:59:30.000Z");
    const earlyMorning = new Date("2026-06-06T00:00:30.000Z");

    expect(resolveDonatedAt("2026-06-06", lateEvening)?.toISOString()).toBe(
      "2026-06-06T23:59:30.000Z"
    );
    expect(resolveDonatedAt("2026-06-06", earlyMorning)?.toISOString()).toBe(
      "2026-06-06T00:00:30.000Z"
    );
  });

  it("does not drift when the same value is resolved repeatedly", () => {
    let current: Date | null = ZEFFY_TIMESTAMP;
    for (let i = 0; i < 5; i++) {
      current = resolveDonatedAt("2026-06-06", current);
    }

    expect(current?.toISOString()).toBe("2026-06-06T16:26:10.000Z");
  });

  it("falls back gracefully on an unparseable value", () => {
    expect(resolveDonatedAt("not-a-date", ZEFFY_TIMESTAMP)).toBeNull();
  });
});
