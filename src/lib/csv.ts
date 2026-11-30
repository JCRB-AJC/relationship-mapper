/**
 * CSV escaping.
 *
 * Worth having in one tested place: donation notes contain commas and line
 * breaks, donor names contain apostrophes and occasionally quotes, and a
 * mis-escaped field does not fail loudly — it shifts every later column in
 * that row, so a spreadsheet silently shows the wrong amount against the
 * wrong donor.
 */

/** Quotes a value if it contains anything that would break the row. */
export function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsvRow(values: unknown[]): string {
  return values.map(escapeCsv).join(",");
}

/**
 * Joins rows with CRLF and prefixes a byte-order mark.
 *
 * Excel on Windows assumes the system codepage without the BOM, which turns
 * accented donor names into mojibake, and it expects CRLF between rows.
 */
export function toCsvFile(rows: string[]): string {
  return "﻿" + rows.join("\r\n");
}
