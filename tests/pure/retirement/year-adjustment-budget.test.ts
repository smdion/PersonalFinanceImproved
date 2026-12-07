import { describe, expect, it } from "vitest";
import {
  yearAdjustmentBudget,
  type YearAdjustmentBudget,
} from "@/lib/pure/retirement/year-adjustment-budget";
import type { RelocationYearAdjustment } from "@/lib/pure/retirement/relocation.types";

type Case = [
  string,
  Pick<RelocationYearAdjustment, "profileId" | "budgetColumn">,
  YearAdjustmentBudget | null,
];

const CASES: Case[] = [
  ["a typed amount", {}, null],
  ["a column with no profile (unread)", { budgetColumn: 1 }, null],
  [
    "a profile with its column",
    { profileId: 3, budgetColumn: 1 },
    { profileId: 3, column: 1 },
  ],
  [
    "a profile without its column",
    { profileId: 3 },
    { profileId: 3, column: null },
  ],
  [
    "a profile id of 0",
    { profileId: 0, budgetColumn: 0 },
    { profileId: 0, column: 0 },
  ],
];

describe("yearAdjustmentBudget", () => {
  it.each(CASES)("reads %s", (_, adjustment, budget) => {
    expect(yearAdjustmentBudget(adjustment)).toEqual(budget);
  });
});
