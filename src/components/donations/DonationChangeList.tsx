"use client";

import {
  describeChanges,
  fieldLabel,
  formatFieldValue,
  type FieldChange,
} from "@/lib/donation-audit-format";

/**
 * The "what changed" cell of an audit entry.
 *
 * Shared by the office-wide history in Settings and the per-donation history
 * on the Donations tab (issue #76). Both are reading the same rows, so a
 * change has to read the same way in both — if one view formatted an amount
 * or a date differently, the two would look like conflicting accounts of what
 * happened, which is the one thing an audit trail must never do.
 */
export default function DonationChangeList({
  action,
  changes,
}: {
  action: string;
  changes: Record<string, FieldChange> | null;
}) {
  if (changes && Object.keys(changes).length > 0) {
    return (
      <ul className="space-y-0.5">
        {Object.entries(changes).map(([field, change]) => (
          <li key={field}>
            <span className="text-gray-500">{fieldLabel(field)}:</span>{" "}
            <span className="line-through text-gray-400">
              {formatFieldValue(field, change.from)}
            </span>{" "}
            → {formatFieldValue(field, change.to)}
          </li>
        ))}
      </ul>
    );
  }

  // No field diff: a creation, a deletion, or a restore.
  return (
    <span className="text-gray-400">
      {describeChanges(action, changes)[0] ?? "—"}
    </span>
  );
}
