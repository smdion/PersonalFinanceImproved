/**
 * withdrawal-trial.ts: one solver trial routed at its own taxable Social
 * Security, the trial `estimateWithdrawalTaxCost` reports.
 */
import { describe, expect, it } from "vitest";
import {
  evaluateAtOwnSS,
  prepareSolverYear,
} from "@/lib/pure/engine/withdrawal-trial";
import {
  computeNonRetirementExclusion,
  computeWithdrawalEligibility,
  type EligibilityRecord,
} from "@/lib/pure/accounts/eligibility";
import { openingTotals } from "@/lib/pure/accounts/opening-totals";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { PERF_CATEGORY_RETIREMENT } from "@/lib/config/display-labels";
import type { ResolvedDecumulationConfig } from "@/lib/pure/engine/types";
import { estimateWithdrawalTaxCost } from "@/lib/pure/engine/withdrawal-solver";
import { NO_INCOME_BESIDE } from "@/lib/pure/engine/draw-cost";
import {
  rmdFirstStart,
  routeFromStart,
} from "@/lib/pure/engine/withdrawal-routing/rmd-first";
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

describe("a trial draws each RMD from its owner's account, as the real year", () => {
  // Alex (75) owes a $20,000 RMD; Sam turns 59½ in September, so Sam's IRA is
  // penalty-free for routing but a draw on it is priced at the months before.
  const ira = (name: string, ownerPersonId: number, year: number) => ({
    name,
    category: "ira" as const,
    taxType: "preTax" as const,
    startingBalance: 400_000,
    portfolioAccountId: ownerPersonId,
    ownerPersonId,
    parentCategory: PERF_CATEGORY_RETIREMENT,
    ownerBirth: { year, month: 3 },
  });
  const alex = ira("Alex IRA", 1, 1951);
  const parts = [alex, ira("Sam IRA", 2, 1967)];
  const indKey = makeIndKey();
  const indBalance = new Map(parts.map((p) => [indKey(p), p.startingBalance]));
  const twoOwners = {
    ...input,
    ...openingTotals(parts),
    totalBalance: 800_000,
    indAccounts: parts,
    indKey,
    indBalance,
    indBasis: new Map(),
    nonRetirement: computeNonRetirementExclusion(parts, indBalance, indKey),
    eligibility: computeWithdrawalEligibility({
      year: 2026,
      indAccounts: parts,
      indBalance,
      indKey,
      indBasis: new Map(),
    }),
    rmdFloor: [{ ...RMD, category: "ira" as const }],
  };

  it("prices no penalty on RMD dollars pinned to the RMD owner", () => {
    const pinned = { ...twoOwners, rmdPins: new Map([[indKey(alex), 20_000]]) };
    const e = evaluateAtOwnSS(20_000, SS * 0.85, prepareSolverYear(pinned));
    expect(e.penaltyCost).toBe(0);
  });

  it("spread by balance with no pins, half lands on Sam's IRA and is priced", () => {
    const e = evaluateAtOwnSS(20_000, SS * 0.85, prepareSolverYear(twoOwners));
    expect(e.penaltyCost).toBeGreaterThan(0);
  });
});

describe("a routing start is only read", () => {
  it.each(ROUTINGS)("%s: one frozen start, any round", (name, mode, allow) => {
    const frozen = deepFreeze({
      ...input,
      accountBalance: makeAccountBalances(),
      balances: makeTaxBuckets(),
      config: makeDecumulationConfig(mode),
      rmdFloor: name.endsWith("no RMD") ? [] : [RMD],
      ...(allow && { eligibility: allowedExposure() }),
    });
    const { bracket } = prepareSolverYear(frozen);
    const start = deepFreeze(rmdFirstStart(80_000, frozen));
    for (const taxableSS of [0, SS * 0.85, 0]) {
      const route = (from: typeof start) =>
        routeFromStart(
          from,
          { ...bracket, taxableSS },
          frozen.eligibility,
          frozen.nonRetirement,
        );
      expect(route(start)).toEqual(route(rmdFirstStart(80_000, frozen)));
    }
  });
});
