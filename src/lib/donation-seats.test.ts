import { describe, it, expect } from "vitest";
import {
  recomputeSeatsForLevel,
  sponsoredSeatsForLevel,
} from "@/lib/donation-seats";

/**
 * Seat recomputation when a donation's sponsorship level changes.
 *
 * The case this was written for is clearing the level (issue #75). Before the
 * fix, clearing nulled the column and left `sponsoredSeats`, `seatsUsed` and
 * the linked event's placeholder invites untouched, so a donation with no
 * sponsorship still held seats on the seating chart.
 *
 * The existing level-to-level behaviour is pinned down here too, because the
 * fix routes both cases through the same function and it would be easy to
 * change one while meaning to change the other.
 */

const at = (
  sponsoredSeats: number | null,
  seatsUsed: number | null,
  assumedSeats: number | null = sponsoredSeats
) => ({ sponsoredSeats, assumedSeats, seatsUsed });

describe("sponsoredSeatsForLevel", () => {
  // This is the decision issue #75 got wrong, in both the API and the modal.
  // Both now read it from here.

  it("returns 0 when the level is cleared, NOT null", () => {
    // null would mean "says nothing about seats", which is what both callers
    // effectively did before — the seats were left behind on the donation and
    // on the seating chart.
    expect(sponsoredSeatsForLevel(null, true)).toBe(0);
    expect(sponsoredSeatsForLevel(10, true)).toBe(0);
  });

  it("returns the level's own count when switching", () => {
    expect(sponsoredSeatsForLevel(10, false)).toBe(10);
    expect(sponsoredSeatsForLevel(0, false)).toBe(0);
  });

  it("returns null for a level that defines no seat count", () => {
    expect(sponsoredSeatsForLevel(null, false)).toBeNull();
  });
});

describe("clearing the sponsorship level", () => {
  // Callers pass 0 for a cleared level: the seats came from the level, so they
  // go back with it.

  it("drops every seat count to zero", () => {
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(10, 10), 0);

    expect(updates).toEqual({ sponsoredSeats: 0, assumedSeats: 0, seatsUsed: 0 });
    expect(reconcileSeatsUsed).toBe(0);
  });

  it("asks for the event's placeholders to be reconciled to zero", () => {
    // Without this the donation says 0 seats while the seating chart still
    // shows the group's TBD seats — the visible half of the bug.
    const { reconcileSeatsUsed } = recomputeSeatsForLevel(at(8, 8), 0);

    expect(reconcileSeatsUsed).toBe(0);
  });

  it("zeroes a manually reduced Using count too", () => {
    // 10 seats included, staff said they are only taking 4. Clearing the
    // level releases all of them, not just the six unused.
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(10, 4), 0);

    expect(updates.seatsUsed).toBe(0);
    expect(updates.sponsoredSeats).toBe(0);
    expect(reconcileSeatsUsed).toBe(0);
  });

  it("leaves a hand-set assumed estimate alone", () => {
    // assumedSeats differs from sponsoredSeats, so somebody set it on purpose;
    // a level change must not silently overwrite their planning figure.
    const { updates } = recomputeSeatsForLevel(at(10, 10, 6), 0);

    expect(updates.assumedSeats).toBeUndefined();
    expect(updates.sponsoredSeats).toBe(0);
  });

  it("handles a donation that had no seat numbers at all", () => {
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(null, null, null), 0);

    expect(updates).toEqual({ sponsoredSeats: 0, assumedSeats: 0, seatsUsed: 0 });
    expect(reconcileSeatsUsed).toBe(0);
  });

  it("does nothing when the seats were already zero", () => {
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(0, 0), 0);

    expect(updates.seatsUsed).toBeUndefined();
    expect(reconcileSeatsUsed).toBeNull();
  });
});

describe("switching between levels", () => {
  it("follows the new level upwards", () => {
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(4, 4), 10);

    expect(updates).toEqual({ sponsoredSeats: 10, assumedSeats: 10, seatsUsed: 10 });
    expect(reconcileSeatsUsed).toBe(10);
  });

  it("follows the new level downwards", () => {
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(10, 10), 4);

    expect(updates.seatsUsed).toBe(4);
    expect(reconcileSeatsUsed).toBe(4);
  });

  it("keeps a deliberately reduced Using count when the new level is bigger", () => {
    // Staff said 4 of 10. Moving to a 20-seat level should not quietly put
    // them back up to 20.
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(10, 4), 20);

    expect(updates.sponsoredSeats).toBe(20);
    expect(updates.seatsUsed).toBeUndefined();
    expect(reconcileSeatsUsed).toBeNull();
  });

  it("clamps a deliberately reduced Using count to a smaller new level", () => {
    const { updates } = recomputeSeatsForLevel(at(10, 8), 6);

    expect(updates.seatsUsed).toBe(6);
  });

  it("changes nothing when the new level has no seat count", () => {
    // null is NOT the cleared case — a level that says nothing about seats
    // leaves the donation's seats as they are.
    const { updates, reconcileSeatsUsed } = recomputeSeatsForLevel(at(10, 10), null);

    expect(updates).toEqual({});
    expect(reconcileSeatsUsed).toBeNull();
  });
});
