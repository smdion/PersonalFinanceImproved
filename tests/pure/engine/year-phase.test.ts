/** A projected year's phase: a working year carries no exclusion; a retirement
 *  year carries its Portfolio-parented balances. */
import { describe, expect, it } from "vitest";
import { yearPhase } from "@/lib/pure/engine/projection-year-handlers/year-phase";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";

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
const ctx = (firstYearFraction: number) => ({
  firstYearFraction,
  indAccounts,
  indKey,
});
const input = { retirementYear: 2030 };

describe("yearPhase", () => {
  it("a year before retirement is a working year, with no exclusion", () => {
    expect(yearPhase(input, 2029, 3, ctx(1), indBalance)).toEqual({
      isAccumulation: true,
      nonRetirement: undefined,
    });
  });

  it("retiring partway through year 0 runs year 0 as a working year", () => {
    expect(yearPhase(input, 2030, 0, ctx(0.5), indBalance).isAccumulation).toBe(
      true,
    );
  });

  it("a retirement year carries only its Portfolio-parented balances", () => {
    const phase = yearPhase(input, 2030, 0, ctx(1), indBalance);
    expect(phase.isAccumulation).toBe(false);
    expect(phase.nonRetirement?.trad.ira).toBe(40_000);
    expect(phase.nonRetirement?.grandTotal).toBe(40_000);
  });

  it("a retirement year with no Portfolio money carries a zero exclusion, not none", () => {
    const phase = yearPhase(
      input,
      2031,
      1,
      ctx(1),
      new Map([[indKey(retirementIra), 100_000]]),
    );
    expect(phase.nonRetirement?.grandTotal).toBe(0);
  });
});
