import { formatCurrency } from "@/lib/currency";

/**
 * How a donation change is described to a person — used by both the history
 * table and the CSV export, so the two always say the same thing about the
 * same entry.
 *
 * Pure functions only: this is imported by a client component as well as by
 * the export route.
 */

export const ACTION_LABELS: Record<string, string> = {
  CREATED: "Created",
  UPDATED: "Edited",
  DELETED: "Deleted",
  APPROVED: "Approved",
  REATTRIBUTED: "Donor changed",
  RESTORED: "Restored",
};

/** Field names as staff would say them, not as the database spells them. */
export const FIELD_LABELS: Record<string, string> = {
  amount: "Amount",
  donorName: "Donor name",
  donorEmail: "Donor email",
  peopleId: "Linked person",
  partnerId: "Linked organization",
  sponsorshipLevelId: "Sponsorship level",
  sponsoredSeats: "Sponsored seats",
  assumedSeats: "Assumed seats",
  seatsUsed: "Seats used",
  seatsReleased: "Seats released",
  seatsChangeNote: "Seats note",
  attendancePlan: "Attendance plan",
  isAnonymous: "Anonymous",
  paymentMethod: "Payment method",
  isRecurring: "Recurring",
  recurringInterval: "Recurring interval",
  tributeType: "Tribute type",
  tributeName: "Tribute name",
  isTaxDeductible: "Tax deductible",
  taxDeductibleAmount: "Tax deductible amount",
  notes: "Notes",
  approvalStatus: "Approval status",
  qbSyncStatus: "QuickBooks sync",
  qbReceiptId: "QuickBooks receipt",
  stripePaymentId: "Stripe payment reference",
  zeffyPaymentId: "Zeffy payment reference",
  stripeSubId: "Stripe subscription",
  calWrittenAt: "Acknowledgment written",
  calSentAt: "Acknowledgment sent",
  donatedAt: "Donation date",
};

/** Optional links that may not survive a deletion, named as staff would. */
export const LINK_LABELS: Record<string, string> = {
  peopleId: "the linked person",
  partnerId: "the linked organization",
  sponsorshipLevelId: "the sponsorship level",
};

const MONEY_FIELDS = new Set(["amount", "taxDeductibleAmount"]);

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function formatFieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (MONEY_FIELDS.has(field) && typeof value === "number") {
    return formatCurrency(value);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    // Dates are stored and shown as UTC calendar dates throughout the app.
    return new Date(value).toLocaleDateString(undefined, { timeZone: "UTC" });
  }
  return String(value);
}

/**
 * A fuller rendering, used only when the ordinary one makes two different
 * values look identical. Keeps UTC, matching how dates are shown everywhere.
 */
function formatPreciseValue(value: unknown, fallback: string): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const when = new Date(value);
    const date = when.toLocaleDateString(undefined, { timeZone: "UTC" });
    // 24-hour on purpose: matches the CSV's own Time column and leaves no
    // AM/PM ambiguity in a record someone may reconcile against a bank.
    const time = when.toLocaleTimeString("en-GB", {
      timeZone: "UTC",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    return `${date} ${time} UTC`;
  }
  return fallback;
}

export type FieldChange = { from: unknown; to: unknown };

/**
 * One line per changed field, as "Amount: $250.00 → $400.00".
 *
 * Returns a sentence for entries that carry no field diff, so a CSV cell is
 * never blank where something did happen.
 */
export function describeChanges(
  action: string,
  changes: Record<string, FieldChange> | null | undefined
): string[] {
  if (changes && Object.keys(changes).length > 0) {
    return Object.entries(changes).map(([field, change]) => {
      let from = formatFieldValue(field, change.from);
      let to = formatFieldValue(field, change.to);

      // A timestamp that moved only in time of day formats to the same date
      // on both sides, which reads as a change that did not happen. Fall back
      // to showing the time so the entry says what actually moved.
      if (from === to && change.from !== change.to) {
        from = formatPreciseValue(change.from, from);
        to = formatPreciseValue(change.to, to);
      }

      return `${fieldLabel(field)}: ${from} → ${to}`;
    });
  }

  if (action === "DELETED") return ["Full record kept in this entry"];
  if (action === "CREATED") return ["Donation added"];
  if (action === "RESTORED") return ["Donation restored from history"];
  return [];
}

/** Who made the change, for display: a person's name, or the system that did. */
export function actorLabel(entry: {
  actorType: string;
  actorName: string | null;
  actorEmail: string | null;
}): string {
  if (entry.actorType === "USER") {
    return entry.actorName || entry.actorEmail || "Unknown user";
  }
  return entry.actorName || entry.actorType.replace(/_/g, " ").toLowerCase();
}

/**
 * Badge colours per action.
 *
 * Shared rather than defined per view: "Deleted" showing red in Settings and
 * grey in the per-donation history would make two views of the same record
 * look like two different records.
 */
export const ACTION_STYLES: Record<string, string> = {
  CREATED: "bg-green-100 text-green-800",
  UPDATED: "bg-blue-100 text-blue-800",
  DELETED: "bg-red-100 text-red-800",
  APPROVED: "bg-indigo-100 text-indigo-800",
  REATTRIBUTED: "bg-amber-100 text-amber-800",
  RESTORED: "bg-teal-100 text-teal-800",
};

/** When a change was made, in the reader's own time zone. */
export function formatWhen(iso: string): string {
  const when = new Date(iso);
  return `${when.toLocaleDateString()} ${when.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}
