/**
 * Recomputing a donation's seat counts when its sponsorship level changes.
 *
 * Extracted from the donation PUT handler so it can be tested. It decides three
 * things that used to be tangled together inline:
 *
 *   - `sponsoredSeats` — how many seats the level includes
 *   - `assumedSeats`   — the planning estimate, but only while it is still
 *                        tracking the level rather than having been set by hand
 *   - `seatsUsed`      — how many they are actually taking, which follows the
 *                        level unless somebody deliberately set it lower
 *
 * and reports whether the linked event's placeholder invites have to be
 * reconciled to match.
 *
 * ## Clearing the level
 *
 * Clearing a donation's level is the same as moving it to a level with no
 * seats: the seats came from the level, so they go back with it. Callers pass
 * `newSponsored: 0` for that case.
 *
 * Before this (issue #75), clearing only nulled the column — `sponsoredSeats`,
 * `seatsUsed` and the event's placeholder invites were all left behind, so a
 * donation with no sponsorship still held seats on the seating chart and
 * nothing on screen explained why.
 *
 * ## What this deliberately does not decide
 *
 * Named guests. Reducing seats below the number of real people already invited
 * is a question for staff, not for this function — the Edit Donation modal
 * raises SeatReducePicker first and deletes the chosen invites before saving.
 * The reconciliation this function asks for only ever removes TBD placeholders,
 * so a real person is never dropped by a seat recount.
 */

/**
 * How many seats a donation's new sponsorship level includes.
 *
 * Thin on purpose: this one decision is where issue #75 actually went wrong,
 * and it went wrong twice, because the API and the Edit Donation modal each
 * made it separately. The API skipped the seat recount entirely when the level
 * was cleared; the modal looked the level up by id, missed, and skipped its
 * "who comes off the invite list" prompt. Same misreading of the same rule, two
 * different symptoms. Both now call this.
 *
 * @param levelSeats  the new level's seat count, or null if it defines none
 * @param cleared     true when the level was cleared rather than switched
 * @returns 0 when cleared (the seats go back with the level), otherwise the
 *          level's own count — null meaning "says nothing about seats".
 */
export function sponsoredSeatsForLevel(
  levelSeats: number | null,
  cleared: boolean
): number | null {
  return cleared ? 0 : levelSeats;
}

export interface DonationSeatFields {
  sponsoredSeats: number | null;
  assumedSeats: number | null;
  seatsUsed: number | null;
}

export interface SeatRecomputation {
  /** Fields to write onto the donation; empty when nothing needs to change. */
  updates: Partial<DonationSeatFields>;
  /**
   * The seat count the linked event's placeholders must be reconciled to, or
   * null when `seatsUsed` did not move and there is nothing to do.
   */
  reconcileSeatsUsed: number | null;
}

/**
 * @param existing      the donation's current seat fields
 * @param newSponsored  the new level's seat count; 0 when the level was
 *                      cleared; null when the new level does not define a seat
 *                      count at all, in which case seats are left alone
 */
export function recomputeSeatsForLevel(
  existing: DonationSeatFields,
  newSponsored: number | null
): SeatRecomputation {
  // A level with no seat count says nothing about seats, so neither do we.
  // Note this is NOT the cleared case: clearing passes 0.
  if (newSponsored === null) {
    return { updates: {}, reconcileSeatsUsed: null };
  }

  const updates: Partial<DonationSeatFields> = { sponsoredSeats: newSponsored };

  // Only follow the level while the estimate was still tracking it. Once
  // somebody has set a different number by hand, that is their planning
  // figure and a level change should not silently overwrite it.
  if (
    existing.assumedSeats == null ||
    existing.assumedSeats === existing.sponsoredSeats
  ) {
    updates.assumedSeats = newSponsored;
  }

  // "Using" normally follows the level. The exception is a count deliberately
  // set below the sponsored number — that choice is kept, and only clamped
  // down if the new level has fewer seats than it. Clearing the level clamps
  // it to 0 either way.
  const oldUsing = existing.seatsUsed;
  const newUsing =
    oldUsing != null && oldUsing !== existing.sponsoredSeats
      ? Math.min(oldUsing, newSponsored)
      : newSponsored;

  if (newUsing === oldUsing) {
    return { updates, reconcileSeatsUsed: null };
  }

  updates.seatsUsed = newUsing;
  return { updates, reconcileSeatsUsed: newUsing };
}
