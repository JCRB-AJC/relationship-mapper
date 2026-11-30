/**
 * Donation dates are handled as UTC calendar dates throughout the app: the
 * edit form reads `donatedAt.slice(0, 10)`, which is the UTC date, and the
 * people page renders with `timeZone: "UTC"`. The date someone sees is the
 * date stored, regardless of where they are.
 *
 * The edit form's `<input type="date">` can only send a date, with no time.
 * Writing that straight to the column replaced the real time of day with
 * midnight — so a Zeffy donation recorded at 16:26 became 00:00, and the
 * processor's actual timestamp was gone. The audit log in #100 is what
 * surfaced it.
 */

/** Milliseconds since UTC midnight — the time of day, with the date removed. */
function timeOfDayUtc(when: Date): number {
  return (
    when.getTime() -
    Date.UTC(
      when.getUTCFullYear(),
      when.getUTCMonth(),
      when.getUTCDate()
    )
  );
}

/**
 * Works out what `donatedAt` should become.
 *
 * - A full timestamp from the caller is taken as given.
 * - A date-only value keeps the existing record's time of day, so editing an
 *   unrelated field does not quietly move when the donation happened.
 * - With no existing record (a new donation) a date-only value is UTC
 *   midnight, which matches how the rest of the app reads these dates.
 *
 * Returns null for empty input so callers can leave the column untouched.
 */
export function resolveDonatedAt(
  incoming: string | null | undefined,
  existing?: Date | null
): Date | null {
  if (!incoming) return null;

  // Anything carrying a time is used as-is.
  if (incoming.includes("T")) {
    const parsed = new Date(incoming);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const match = incoming.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    const parsed = new Date(incoming);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const [, year, month, day] = match;
  const midnightUtc = Date.UTC(Number(year), Number(month) - 1, Number(day));

  if (!existing) return new Date(midnightUtc);

  return new Date(midnightUtc + timeOfDayUtc(existing));
}
