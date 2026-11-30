"use client";

import { useEffect, useState } from "react";
import DonationChangeList from "@/components/donations/DonationChangeList";
import {
  ACTION_STYLES,
  actionLabel,
  actorLabel,
  formatWhen,
  type FieldChange,
} from "@/lib/donation-audit-format";

/**
 * One donation's change history, read-only (issue #76).
 *
 * Opened from the History link on the Donations tab. Deliberately has no
 * controls: this is the record of what happened, and the point of an audit
 * trail is that looking at it cannot change it. Editing lives in the Edit
 * modal, which is admin-only; restoring a deleted donation lives in Settings.
 */

type HistoryEntry = {
  id: string;
  createdAt: string;
  action: string;
  actorType: string;
  actorName: string | null;
  actorEmail: string | null;
  changes: Record<string, FieldChange> | null;
};

export default function DonationHistoryModal({
  fundraiserId,
  donationId,
  donorName,
  onClose,
}: {
  fundraiserId: string;
  donationId: string;
  donorName: string;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const res = await fetch(
          `/api/fundraisers/${fundraiserId}/donations/${donationId}/history`
        );
        if (!res.ok) throw new Error("Could not load the history");
        const data = await res.json();
        if (active) setEntries(data.entries ?? []);
      } catch {
        if (active) setError("Could not load this donation's history.");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [fundraiserId, donationId]);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl mx-4 max-h-[90vh] flex flex-col">
        <div className="p-4 border-b flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              Donation History
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {donorName} · every recorded change, newest first
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            &times;
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && <p className="text-sm text-gray-500">Loading…</p>}

          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          {!loading && !error && entries.length === 0 && (
            <p className="text-sm text-gray-500">
              No changes have been recorded for this donation.
            </p>
          )}

          {!loading && !error && entries.length > 0 && (
            <ol className="space-y-3">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="border border-gray-200 rounded-md p-3"
                >
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                        ACTION_STYLES[entry.action] ?? "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {actionLabel(entry.action)}
                    </span>
                    <span className="text-xs text-gray-500 whitespace-nowrap">
                      {formatWhen(entry.createdAt)}
                    </span>
                  </div>

                  <div className="text-xs text-gray-600 mb-1.5">
                    {actorLabel(entry)}
                    {entry.actorType !== "USER" && (
                      <span className="text-gray-400"> · automatic</span>
                    )}
                  </div>

                  <div className="text-sm text-gray-700">
                    <DonationChangeList
                      action={entry.action}
                      changes={entry.changes}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="p-4 border-t flex items-center justify-between">
          <p className="text-xs text-gray-400">
            A record of changes — nothing here can be edited.
          </p>
          <button
            onClick={onClose}
            className="border border-gray-300 text-gray-700 px-4 py-2 rounded-md hover:bg-gray-50 text-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
