/**
 * withdrawal-trial.ts: one solver trial routed at its own taxable Social
 * Security, the trial `estimateWithdrawalTaxCost` reports.
 */
import { describe, expect, it } from "vitest";
import { evaluateAtOwnSS } from "@/lib/pure/engine/withdrawal-trial";
import { estimateWithdrawalTaxCost } from "@/lib/pure/engine/withdrawal-solver";
import { NO_INCOME_BESIDE } from "@/lib/pure/engine/draw-cost";
import {
  makeDecumulationConfig,
  makeAccountBalances,
  makeTaxBuckets,
  TEST_BRACKETS,
} from "../fixtures/engine-fixtures";
import { noHeldLedger } from "../fixtures/no-held-ledger";
import { shippedTaxTables } from "../../helpers/tax-data";

const SS = 30_000;
const accountBalance = makeAccountBalances();
const input = {
  ...noHeldLedger(accountBalance, 2026),
  pay: NO_INCOME_BESIDE,
  rmdFloor: [],
  ssSurplus: 0,
  afterTaxNeed: 60_000,
  ssIncome: SS,
  filingStatus: "MFJ" as const,
  config: makeDecumulationConfig({ withdrawalRoutingMode: "bracket_filling" }),
  taxRates: {
    grossUpForTaxes: true,
    traditionalFallbackRate: 0.15,
    roth: 0,
    hsa: 0,
    brokerage: 0.15,
    taxBrackets: TEST_BRACKETS,
    ltcgBrackets: shippedTaxTables().ltcgBrackets,
    rothBracketTarget: 0.22,
  },
  balances: makeTaxBuckets(),
  accountBalance,
  totalBalance: 1_050_000,
};

describe("evaluateAtOwnSS", () => {
  it("routes within $1 of the taxable share its own draw makes", () => {
    const e = evaluateAtOwnSS(70_000, SS * 0.85, input);
    expect(Math.abs(e.taxableSS - e.routedWithSS)).toBeLessThanOrEqual(1);
  });

  it("is the trial a fixed withdrawal's estimate reports", () => {
    const e = evaluateAtOwnSS(70_000, SS * 0.85, input);
    const fixed = estimateWithdrawalTaxCost({
      ...input,
      fixedGrossWithdrawal: 70_000,
    });
    expect(fixed.taxableSS).toBe(e.routedWithSS);
    expect(fixed.estimatedTax).toBe(e.taxCost);
  });
});
