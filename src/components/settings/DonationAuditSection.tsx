"use client";

import { useCallback, useEffect, useState } from "react";
import { formatCurrency } from "@/lib/currency";

/**
 * Donation change history, shown in Settings (issue #76).
 *
 * Settings is already admin-only, which is the right gate for a view that
 * shows donor names and amounts. The API scopes to the caller's office on
 * top of that.
 */

type AuditEntry = {
  id: string;
  createdAt: string;
  action: string;
  actorType: string;
  actorName: string | null;
  actorEmail: string | null;
  donationId: string;
  fundraiserId: string;
  fundraiserTitle: string | null;
  donorName: string | null;
  donationDeleted: boolean;
  amount: number | null;
  paymentMethod: string | null;
  qbSyncStatus: string | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
};

type Fundraiser = { id: string; title: string };

const ACTIONS = [
  { value: "", label: "All changes" },
  { value: "CREATED", label: "Created" },
  { value: "UPDATED", label: "Edited" },
  { value: "DELETED", label: "Deleted" },
  { value: "APPROVED", label: "Approved" },
  { value: "REATTRIBUTED", label: "Donor changed" },
  { value: "RESTORED", label: "Restored" },
];

const ACTION_STYLES: Record<string, string> = {
  CREATED: "bg-green-100 text-green-800",
  UPDATED: "bg-blue-100 text-blue-800",
  DELETED: "bg-red-100 text-red-800",
  APPROVED: "bg-indigo-100 text-indigo-800",
  REATTRIBUTED: "bg-amber-100 text-amber-800",
  RESTORED: "bg-teal-100 text-teal-800",
};

const ACTION_LABELS: Record<string, string> = {
  CREATED: "Created",
  UPDATED: "Edited",
  DELETED: "Deleted",
  APPROVED: "Approved",
  REATTRIBUTED: "Donor changed",
  RESTORED: "Restored",
};

/** Field names as staff would say them, not as the database spells them. */
const FIELD_LABELS: Record<string, string> = {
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
  calWrittenAt: "Acknowledgment written",
  calSentAt: "Acknowledgment sent",
  donatedAt: "Donation date",
};

const MONEY_FIELDS = new Set(["amount", "taxDeductibleAmount"]);

/** Optional links that may not survive a deletion, named as staff would. */
const LINK_LABELS: Record<string, string> = {
  peopleId: "the linked person",
  partnerId: "the linked organization",
  sponsorshipLevelId: "the sponsorship level",
};

function labelFor(field: string) {
  return FIELD_LABELS[field] ?? field;
}

function formatValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (MONEY_FIELDS.has(field) && typeof value === "number") {
    return formatCurrency(value);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return new Date(value).toLocaleDateString();
  }
  const text = String(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

function formatWhen(iso: string) {
  const when = new Date(iso);
  return `${when.toLocaleDateString()} ${when.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function actorLabel(entry: AuditEntry) {
  if (entry.actorType === "USER") {
    return entry.actorName || entry.actorEmail || "Unknown user";
  }
  return entry.actorName || entry.actorType.replace(/_/g, " ").toLowerCase();
}

export default function DonationAuditSection() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [fundraisers, setFundraisers] = useState<Fundraiser[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const [action, setAction] = useState("");
  const [fundraiserId, setFundraiserId] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const buildQuery = useCallback(
    (offset: number) => {
      const params = new URLSearchParams();
      if (action) params.set("action", action);
      if (fundraiserId) params.set("fundraiserId", fundraiserId);
      if (actor.trim()) params.set("actor", actor.trim());
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (offset) params.set("offset", String(offset));
      return params.toString();
    },
    [action, fundraiserId, actor, from, to]
  );

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/audit/donations?${buildQuery(offset)}`);
        if (!res.ok) throw new Error("Could not load the change history");
        const data = await res.json();
        setEntries((prev) =>
          offset === 0 ? data.entries : [...prev, ...data.entries]
        );
        setTotal(data.total);
        setHasMore(data.hasMore);
      } catch {
        setError("Could not load the change history. Try again.");
      } finally {
        setLoading(false);
      }
    },
    [buildQuery]
  );

  // Re-run whenever a filter changes, starting from the first page again.
  useEffect(() => {
    load(0);
  }, [load]);

  useEffect(() => {
    fetch("/api/fundraisers")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setFundraisers(data.map((f) => ({ id: f.id, title: f.title })));
        }
      })
      .catch(() => {
        /* the filter is optional; leave it empty if the list fails */
      });
  }, []);

  const filtersApplied = Boolean(action || fundraiserId || actor || from || to);

  async function handleRestore(entry: AuditEntry) {
    const label = entry.donorName ?? "this donation";
    const amount = entry.amount != null ? ` (${formatCurrency(entry.amount)})` : "";
    if (!window.confirm(`Restore ${label}${amount}? It will be added back to ${entry.fundraiserTitle ?? "its fundraiser"} and counted in the total again.`)) {
      return;
    }

    setRestoringId(entry.id);
    setNotice("");
    setError("");
    try {
      const res = await fetch(`/api/audit/donations/${entry.id}/restore`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        // The API explains every refusal in plain language; show that rather
        // than a generic failure.
        setError(data.error ?? "Could not restore that donation.");
        return;
      }

      const dropped = (data.droppedLinks ?? []) as string[];
      setNotice(
        dropped.length
          ? `Restored, but could not reattach ${dropped
              .map((d) => LINK_LABELS[d] ?? d)
              .join(" or ")} because that record no longer exists.`
          : "Donation restored, and the fundraiser total updated."
      );
      await load(0);
    } catch {
      setError("Could not restore that donation.");
    } finally {
      setRestoringId(null);
    }
  }

  function clearFilters() {
    setAction("");
    setFundraiserId("");
    setActor("");
    setFrom("");
    setTo("");
  }

  return (
    <div className="bg-white rounded-lg shadow p-6 mt-6">
      <h2 className="text-lg font-semibold text-indigo-900 mb-1">
        Donation History
      </h2>
      <p className="text-sm text-gray-500 mb-4">
        Every change to a donation — who made it, when, and what changed.
        Deleted donations stay here, which is the only remaining record of
        them.
      </p>

      <div className="flex flex-wrap gap-3 mb-4">
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="border border-gray-300 rounded-md px-3 py-2 text-sm"
          aria-label="Filter by type of change"
        >
          {ACTIONS.map((a) => (
            <option key={a.value} value={a.value}>
              {a.label}
            </option>
          ))}
        </select>

        <select
          value={fundraiserId}
          onChange={(e) => setFundraiserId(e.target.value)}
          className="border border-gray-300 rounded-md px-3 py-2 text-sm"
          aria-label="Filter by fundraiser"
        >
          <option value="">All fundraisers</option>
          {fundraisers.map((f) => (
            <option key={f.id} value={f.id}>
              {f.title}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          placeholder="Who made the change"
          className="border border-gray-300 rounded-md px-3 py-2 text-sm"
          aria-label="Filter by who made the change"
        />

        <label className="flex items-center gap-2 text-sm text-gray-600">
          From
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="border border-gray-300 rounded-md px-2 py-2 text-sm"
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-gray-600">
          To
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="border border-gray-300 rounded-md px-2 py-2 text-sm"
          />
        </label>

        {filtersApplied && (
          <button
            onClick={clearFilters}
            className="text-sm text-indigo-700 hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {error && (
        <p className="text-sm text-red-600 mb-3" role="alert">
          {error}
        </p>
      )}

      {notice && (
        <p className="text-sm text-teal-700 mb-3" role="status">
          {notice}
        </p>
      )}

      {!loading && entries.length === 0 ? (
        <p className="text-sm text-gray-500 py-6">
          {filtersApplied
            ? "No changes match those filters."
            : "No donation changes recorded yet. Entries appear here as donations are created, edited or deleted."}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b border-gray-200">
                  <th className="py-2 pr-4 font-medium">When</th>
                  <th className="py-2 pr-4 font-medium">Change</th>
                  <th className="py-2 pr-4 font-medium">Donation</th>
                  <th className="py-2 pr-4 font-medium">By</th>
                  <th className="py-2 font-medium">What changed</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-gray-100 align-top"
                  >
                    <td className="py-3 pr-4 whitespace-nowrap text-gray-600">
                      {formatWhen(entry.createdAt)}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                          ACTION_STYLES[entry.action] ??
                          "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {ACTION_LABELS[entry.action] ?? entry.action}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-navy">
                        {entry.donorName ?? "Unknown donor"}
                      </div>
                      <div className="text-xs text-gray-500">
                        {entry.fundraiserTitle ?? "Unknown fundraiser"}
                        {entry.amount != null && (
                          <> · {formatCurrency(entry.amount)}</>
                        )}
                      </div>
                      {entry.donationDeleted && (
                        <div className="text-xs text-red-600 mt-0.5">
                          no longer in the system
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-gray-700">
                      <div>{actorLabel(entry)}</div>
                      {entry.actorType !== "USER" && (
                        <div className="text-xs text-gray-400">automatic</div>
                      )}
                    </td>
                    <td className="py-3 text-gray-700">
                      {entry.action === "DELETED" && entry.donationDeleted && (
                        <button
                          onClick={() => handleRestore(entry)}
                          disabled={restoringId === entry.id}
                          className="mb-2 border border-teal-600 text-teal-700 px-3 py-1 rounded-md hover:bg-teal-50 text-xs disabled:opacity-50"
                        >
                          {restoringId === entry.id ? "Restoring…" : "Restore this donation"}
                        </button>
                      )}
                      {entry.changes ? (
                        <ul className="space-y-0.5">
                          {Object.entries(entry.changes).map(
                            ([field, change]) => (
                              <li key={field}>
                                <span className="text-gray-500">
                                  {labelFor(field)}:
                                </span>{" "}
                                <span className="line-through text-gray-400">
                                  {formatValue(field, change.from)}
                                </span>{" "}
                                → {formatValue(field, change.to)}
                              </li>
                            )
                          )}
                        </ul>
                      ) : (
                        <span className="text-gray-400">
                          {entry.action === "DELETED"
                            ? "Full record kept in this entry"
                            : entry.action === "CREATED"
                              ? "Donation added"
                              : "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between mt-4">
            <p className="text-xs text-gray-500">
              Showing {entries.length} of {total}
            </p>
            {hasMore && (
              <button
                onClick={() => load(entries.length)}
                disabled={loading}
                className="border border-gray-300 text-gray-700 px-3 py-2 rounded-md hover:bg-gray-50 text-sm disabled:opacity-50"
              >
                {loading ? "Loading…" : "Show more"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
