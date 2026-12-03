/** estimateYearDraw: a year's withdrawal sized against its own tax, worked by hand. */
import { describe, expect, it } from "vitest";
import { estimateYearDraw } from "@/lib/pure/engine/projection-year-handlers/draw-estimate";
import { NO_INCOME_BESIDE } from "@/lib/pure/engine/draw-cost";
import {
  makeAccountBalances,
  makeDecumulationConfig,
  makeTaxBuckets,
} from "../fixtures/engine-fixtures";
import { noHeldLedger } from "../fixtures/no-held-ledger";

/** 500,000 of Traditional money and nothing else, a flat `rate` with no
 *  brackets, and no Social Security. */
const run = (rate: number, afterTaxNeed: number) => {
  const buckets = makeTaxBuckets({
    preTax: 500_000,
    taxFree: 0,
    hsa: 0,
    afterTax: 0,
    afterTaxBasis: 0,
  });
  const accountBalance = makeAccountBalances(buckets);
  const ledger = noHeldLedger(accountBalance, 2030);
  return estimateYearDraw(
    {
      input: { filingStatus: "MFJ" },
      indAccounts: ledger.indAccounts,
      indKey: ledger.indKey,
    } as never,
    {
      balances: buckets,
      accountBalance,
      indBalance: ledger.indBalance,
      indBasis: ledger.indBasis,
    } as never,
    {
      year: 2030,
      config: makeDecumulationConfig(),
      eligibility: undefined,
      taxRates: {
        traditionalFallbackRate: rate,
        roth: 0,
        hsa: 0,
        brokerage: 0.15,
      },
      tables: {
        grownTaxBrackets: undefined,
        grownStandardDeduction: undefined,
        grownLtcgBrackets: {},
      },
      ssIncome: 0,
      retirementBasisRatio: undefined,
      setup: { nonRetirement: ledger.nonRetirement, totalBalance: 500_000 },
    } as never,
    { afterTaxNeed, pay: NO_INCOME_BESIDE, ssSurplus: 0, rmdFloor: [] },
  );
};

describe("estimateYearDraw", () => {
  // 9,000 after a flat 10%: 9,000 / 0.9 = 10,000 drawn, 1,000 of tax.
  it("a 9,000 need at a flat 10% draws 10,000", () => {
    const estimate = run(0.1, 9_000);
    expect(estimate.targetWithdrawal).toBe(10_000);
    expect(estimate.estimatedTax).toBe(1_000);
  });

  // The year's own rate: 9,000 / 0.8 = 11,250 at 20%.
  it("the same need at the year's 20% draws 11,250", () => {
    expect(run(0.2, 9_000).targetWithdrawal).toBe(11_250);
  });
});
