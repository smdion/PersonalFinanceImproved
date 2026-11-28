/** A withholding table continues when each row's base is what the row before
 *  it reaches at its threshold (IRS Publication 15-T), within $1. */
import { describe, expect, it } from "vitest";
import {
  withContinuityWarning,
  withholdingContinuityBreaks,
} from "@/lib/pure/tax/withholding-continuity";
import type { W4FilingStatus } from "@/lib/config/filing-status";

// 2026-shaped rows, invented: 10% from $6,400 to $18,325, then 12%.
const rows = [
  { threshold: 0, baseWithholding: 0, rate: 0 },
  { threshold: 6400, baseWithholding: 0, rate: 0.1 },
  { threshold: 18325, baseWithholding: 1192.5, rate: 0.12 },
];

describe("withholdingContinuityBreaks", () => {
  it("finds none in a table whose rows continue", () => {
    expect(withholdingContinuityBreaks(rows)).toEqual([]);
  });

  it("finds a row more than $1 off, with the base it should have", () => {
    const broken = [
      ...rows.slice(0, 2),
      { ...rows[2]!, baseWithholding: 1100 },
    ];
    expect(withholdingContinuityBreaks(broken)).toEqual([
      { threshold: 18325, baseWithholding: 1100, rate: 0.12, expected: 1192.5 },
    ]);
  });

  it("allows a $1 rounding gap", () => {
    const rounded = [
      ...rows.slice(0, 2),
      { ...rows[2]!, baseWithholding: 1193 },
    ];
    expect(withholdingContinuityBreaks(rounded)).toEqual([]);
  });
});

describe("withContinuityWarning", () => {
  const saved = (brackets: typeof rows) =>
    withContinuityWarning({
      filingStatus: "Single" as W4FilingStatus,
      w4Checkbox: true,
      brackets,
    })([{ id: 7 }]);

  it("adds to the saved row a warning naming the table and its first row that doesn't continue", () => {
    const broken = [
      ...rows.slice(0, 2),
      { ...rows[2]!, baseWithholding: 1100 },
    ];
    expect(saved(broken)).toEqual({
      id: 7,
      warning:
        "The Single (multiple jobs) table doesn't continue at $18,325.00: that row's base is $1,100.00, but the row before it reaches $1,192.50 there. It's saved. Check it against IRS Publication 15-T.",
    });
  });

  it("adds no warning for a table whose rows continue", () => {
    expect(saved(rows)).toEqual({ id: 7, warning: null });
  });
});
