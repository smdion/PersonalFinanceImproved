/** A projected year's phase: a working year carries no exclusion; a retirement
 *  year carries its Portfolio-parented balances. The retirement year is a
 *  retirement year, year 0 included, pay or not. */
import { describe, expect, it } from "vitest";
import {
  isWorkingYear,
  yearPhase,
} from "@/lib/pure/engine/projection-year-handlers/year-phase";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";
import { household } from "../fixtures/two-person-household";

const indKey = makeIndKey();
const retirementIra = makeIndividualAccount({
  name: "Retirement IRA",
  category: "ira",
  parentCategory: "Retirement",
});
const portfolioIra = makeIndividualAccount({
  name: "Portfolio IRA",
  category: "ira",
  parentCategory: "Portfolio",
});
const indAccounts = [retirementIra, portfolioIra];
const indBalance = new Map([
  [indKey(retirementIra), 100_000],
  [indKey(portfolioIra), 40_000],
]);

/** The fixture household (as of 2026-03-07), paid, retiring in 2026, year 0. */
const ctx = {
  input: household([], { retirementYear: 2026, currentSalary: 100_000 }),
  indAccounts,
  indKey,
};

describe("isWorkingYear", () => {
  it("every year before the retirement year is a working year; the retirement year and later aren't", () => {
    const input = { retirementYear: 2030 };
    expect(isWorkingYear(input, 2029)).toBe(true);
    expect(isWorkingYear(input, 2030)).toBe(false);
    expect(isWorkingYear(input, 2031)).toBe(false);
  });
});

describe("yearPhase", () => {
  it("a year before retirement is a working year, with no exclusion", () => {
    expect(yearPhase(2025, ctx, indBalance)).toEqual({
      isAccumulation: true,
      nonRetirement: undefined,
    });
  });

  it("a retirement year 0 is retired, with someone paid in it, and carries only its Portfolio-parented balances", () => {
    const phase = yearPhase(2026, ctx, indBalance);
    expect(phase.isAccumulation).toBe(false);
    expect(phase.nonRetirement?.trad.ira).toBe(40_000);
    expect(phase.nonRetirement?.grandTotal).toBe(40_000);
  });

  it("a retirement year with no Portfolio money carries a zero exclusion, not none", () => {
    const phase = yearPhase(
      2027,
      ctx,
      new Map([[indKey(retirementIra), 100_000]]),
    );
    expect(phase.nonRetirement?.grandTotal).toBe(0);
  });
});
