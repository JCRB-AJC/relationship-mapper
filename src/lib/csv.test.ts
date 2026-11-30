import { describe, it, expect } from "vitest";
import { escapeCsv, toCsvRow, toCsvFile } from "./csv";

describe("escapeCsv", () => {
  it("leaves ordinary text alone", () => {
    expect(escapeCsv("Pat Example")).toBe("Pat Example");
  });

  it("quotes a value containing a comma, so later columns do not shift", () => {
    expect(escapeCsv("Example Foundation, Inc.")).toBe(
      '"Example Foundation, Inc."'
    );
  });

  it("doubles embedded quotes", () => {
    expect(escapeCsv('Pat "Paddy" Example')).toBe('"Pat ""Paddy"" Example"');
  });

  it("quotes a value containing a line break, as donation notes do", () => {
    expect(escapeCsv("Pledged at gala\nPaid by cheque")).toBe(
      '"Pledged at gala\nPaid by cheque"'
    );
  });

  it("writes null and undefined as empty, not as the words", () => {
    expect(escapeCsv(null)).toBe("");
    expect(escapeCsv(undefined)).toBe("");
    expect(escapeCsv("")).toBe("");
  });

  it("keeps numbers and booleans readable", () => {
    expect(escapeCsv(400)).toBe("400");
    expect(escapeCsv(0)).toBe("0");
    expect(escapeCsv(false)).toBe("false");
  });
});

describe("toCsvRow", () => {
  it("keeps the column count right when a field contains a comma", () => {
    const row = toCsvRow(["2026-11-30", "Edited", "Example Foundation, Inc.", "400.00"]);

    expect(row).toBe('2026-11-30,Edited,"Example Foundation, Inc.",400.00');
    // Four columns: the quoted comma must not be counted as a separator.
    expect(row.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).toHaveLength(4);
  });

  it("renders a missing value as an empty column rather than dropping it", () => {
    expect(toCsvRow(["a", null, "c"])).toBe("a,,c");
  });
});

describe("toCsvFile", () => {
  it("starts with a byte-order mark so Excel reads it as UTF-8", () => {
    expect(toCsvFile(["name", "Zoë"]).charCodeAt(0)).toBe(0xfeff);
  });

  it("separates rows with CRLF", () => {
    expect(toCsvFile(["a", "b"])).toBe("﻿a\r\nb");
  });

  it("round-trips an accented name unchanged", () => {
    const file = toCsvFile([toCsvRow(["Zoë Ünicode"])]);

    expect(file).toContain("Zoë Ünicode");
  });
});
