/**
 * withdrawal-trial.ts: one solver trial routed at its own taxable Social
 * Security, the trial `estimateWithdrawalTaxCost` reports.
 */
import { describe, expect, it } from "vitest";
import {
  evaluateAtOwnSS,
  prepareSolverYear,
} from "@/lib/pure/engine/withdrawal-trial";
import type { EligibilityRecord } from "@/lib/pure/accounts/eligibility";
import type { ResolvedDecumulationConfig } from "@/lib/pure/engine/types";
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
    const e = evaluateAtOwnSS(70_000, SS * 0.85, prepareSolverYear(input));
    expect(Math.abs(e.taxableSS - e.routedWithSS)).toBeLessThanOrEqual(1);
  });

  it("is the trial a fixed withdrawal's estimate reports", () => {
    const e = evaluateAtOwnSS(70_000, SS * 0.85, prepareSolverYear(input));
    const fixed = estimateWithdrawalTaxCost({
      ...input,
      fixedGrossWithdrawal: 70_000,
    });
    expect(fixed.taxableSS).toBe(e.routedWithSS);
    expect(fixed.estimatedTax).toBe(e.taxCost);
  });
});

/** Frozen throughout, so a write anywhere in routing or pricing throws. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** The 401(k) penalty-exposed but allowed: routing's last-resort pass. */
function allowedExposure(): EligibilityRecord {
  const zero = { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 };
  const exposed = { ...zero, "401k": 100_000 };
  return {
    byKey: new Map(),
    totalPenaltyExposed: 100_000,
    penaltyExposedTrad: exposed,
    penaltyExposedRoth: { ...zero },
    penaltyExposedTotal: { ...exposed },
    penaltyExposedTradStillExcluded: { ...zero },
    penaltyExposedRothStillExcluded: { ...zero },
    penaltyExposedTotalStillExcluded: { ...zero },
    totalPenaltyExposedStillExcluded: 0,
    reachableByCategory: {},
  };
}

const RMD = {
  category: "401k" as const,
  withdrawal: 20_000,
  traditionalWithdrawal: 20_000,
  rothWithdrawal: 0,
  cappedByAccount: false,
  cappedByTaxType: false,
  remainingNeed: 0,
};

const ROUTINGS: [string, Partial<ResolvedDecumulationConfig>, boolean][] = [
  ["bracket filling", { withdrawalRoutingMode: "bracket_filling" }, false],
  ["percentage", { withdrawalRoutingMode: "percentage" }, false],
  ["waterfall with no RMD", { withdrawalRoutingMode: "waterfall" }, false],
  [
    "waterfall with the Roth bracket overlay",
    { withdrawalRoutingMode: "waterfall", rothBracketTarget: 0.12 },
    false,
  ],
  [
    "the last-resort allowance",
    { withdrawalRoutingMode: "waterfall", avoidPenalizedWithdrawals: true },
    true,
  ],
];

describe("a solver year is only read", () => {
  it.each(ROUTINGS)("%s: frozen, Maps unchanged", (name, mode, allow) => {
    const frozen = deepFreeze({
      ...input,
      accountBalance: makeAccountBalances(),
      balances: makeTaxBuckets(),
      config: makeDecumulationConfig(mode),
      rmdFloor: name.endsWith("no RMD") ? [] : [RMD],
      ...(allow && { eligibility: allowedExposure() }),
    });
    const balanceBefore = [...frozen.indBalance];
    const basisBefore = [...frozen.indBasis];
    const year = deepFreeze(prepareSolverYear(frozen));
    const first = evaluateAtOwnSS(80_000, SS * 0.85, year);
    expect(evaluateAtOwnSS(80_000, SS * 0.85, year)).toEqual(first);
    expect(
      evaluateAtOwnSS(80_000, SS * 0.85, prepareSolverYear(frozen)),
    ).toEqual(first);
    // Below the RMD: the trial takes only part of it first.
    expect(evaluateAtOwnSS(10_000, SS * 0.85, year).routedUnmet).toBe(0);
    expect(() => estimateWithdrawalTaxCost(frozen)).not.toThrow();
    expect([...frozen.indBalance]).toEqual(balanceBefore);
    expect([...frozen.indBasis]).toEqual(basisBefore);
  });
});
