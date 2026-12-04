/**
 * Unit tests for computeEarlyWithdrawalPenalty (penalty-hard-exclusion
 * behavior).
 *
 * Acceptance criteria exercised here:
 *   6. Cost path is exercised — penaltyCost === rate × penalizedAmount,
 *      with the correct rate per account type (10% IRA/401k/403b vs 20%
 *      HSA — this codebase's deliberate deviation from the design doc's
 *      uniform-10% instruction; see early-withdrawal-penalty.ts's docblock).
 *   9. Conservation — penalized = max(0, withdrawn - penaltyFreeAmount),
 *      never negative, never double-counted.
 */
import { describe, it, expect } from "vitest";
import {
  computeEarlyWithdrawalPenalty,
  penalizedDraw,
} from "@/lib/pure/accounts/early-withdrawal-penalty";
import {
  computeWithdrawalEligibility,
  type AccountEligibility,
  type EligibilityRecord,
} from "@/lib/pure/accounts/eligibility";
import type { RothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import type { AccountCategory } from "@/lib/config/account-types";
import {
  EARLY_WITHDRAWAL_PENALTY_RATE,
  HSA_NON_MEDICAL_PENALTY_RATE,
} from "@/lib/constants";

function makeExposure(
  entries: Record<
    string,
    {
      category: AccountCategory;
      penaltyFreeAmount: number;
      penaltyExposedAmount: number;
    }
  >,
): EligibilityRecord {
  const byKey = new Map<string, AccountEligibility>(
    Object.entries(entries).map(([key, e]) => [
      key,
      {
        indKey: key,
        category: e.category,
        taxType: "preTax",
        penaltyFreeAmount: e.penaltyFreeAmount,
        penaltyExposedAmount: e.penaltyExposedAmount,
        locked: e.penaltyFreeAmount <= 0 && e.penaltyExposedAmount > 0,
        reason: { kind: "always_available" },
        allowPenalizedWithdrawals: false,
      },
    ]),
  );
  return {
    byKey,
    totalPenaltyExposed: 0,
    penaltyExposedTrad: {} as Record<AccountCategory, number>,
    penaltyExposedRoth: {} as Record<AccountCategory, number>,
    penaltyExposedTotal: {} as Record<AccountCategory, number>,
    // No account allows a penalized draw.
    penaltyExposedTradStillExcluded: {} as Record<AccountCategory, number>,
    penaltyExposedRothStillExcluded: {} as Record<AccountCategory, number>,
    penaltyExposedTotalStillExcluded: {} as Record<AccountCategory, number>,
    totalPenaltyExposedStillExcluded: 0,
    reachableByCategory: {},
  };
}

describe("computeEarlyWithdrawalPenalty", () => {
  it("charges the standard 10% rate on a traditional IRA/401k/403b", () => {
    const exposure = makeExposure({
      k1: {
        category: "401k",
        penaltyFreeAmount: 0,
        penaltyExposedAmount: 50000,
      },
    });
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map([["k1", 10000]]),
    });
    expect(result.penalizedAmount).toBe(10000);
    expect(result.penaltyCost).toBeCloseTo(
      10000 * EARLY_WITHDRAWAL_PENALTY_RATE,
      2,
    );
    expect(EARLY_WITHDRAWAL_PENALTY_RATE).toBe(0.1);
  });

  it("charges the higher 20% rate on HSA non-medical withdrawals, not the 10% IRA rate", () => {
    const exposure = makeExposure({
      k1: {
        category: "hsa",
        penaltyFreeAmount: 0,
        penaltyExposedAmount: 20000,
      },
    });
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map([["k1", 5000]]),
    });
    expect(result.penalizedAmount).toBe(5000);
    expect(result.penaltyCost).toBeCloseTo(
      5000 * HSA_NON_MEDICAL_PENALTY_RATE,
      2,
    );
    expect(HSA_NON_MEDICAL_PENALTY_RATE).toBe(0.2);
    expect(result.penaltyCost).toBeGreaterThan(
      5000 * EARLY_WITHDRAWAL_PENALTY_RATE,
    );
  });

  it("only prices the portion of a withdrawal beyond the account's penalty-free capacity", () => {
    const exposure = makeExposure({
      k1: {
        category: "ira",
        penaltyFreeAmount: 15000,
        penaltyExposedAmount: 5000,
      },
    });
    // Withdraws 18000 -- 15000 is the penalty-free capacity, so only 3000
    // of this specific draw is penalized, not the full 5000 of exposure
    // (which was never all withdrawn).
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map([["k1", 18000]]),
    });
    expect(result.penalizedAmount).toBe(3000);
    expect(result.penaltyCost).toBeCloseTo(
      3000 * EARLY_WITHDRAWAL_PENALTY_RATE,
      2,
    );
  });

  it("charges zero when the withdrawal stays within penalty-free capacity (the default, avoidPenalizedWithdrawals: true, path)", () => {
    const exposure = makeExposure({
      k1: {
        category: "ira",
        penaltyFreeAmount: 40000,
        penaltyExposedAmount: 60000,
      },
    });
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map([["k1", 40000]]),
    });
    expect(result.penalizedAmount).toBe(0);
    expect(result.penaltyCost).toBe(0);
    expect(result.byKey.size).toBe(0);
  });

  it("never charges a negative penalty when withdrawn is less than penaltyFreeAmount", () => {
    const exposure = makeExposure({
      k1: {
        category: "ira",
        penaltyFreeAmount: 100000,
        penaltyExposedAmount: 0,
      },
    });
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map([["k1", 500]]),
    });
    expect(result.penaltyCost).toBe(0);
    expect(result.penalizedAmount).toBe(0);
  });

  it("sums penalty cost across multiple accounts independently, mixing HSA and IRA rates", () => {
    const exposure = makeExposure({
      ira1: {
        category: "ira",
        penaltyFreeAmount: 0,
        penaltyExposedAmount: 10000,
      },
      hsa1: {
        category: "hsa",
        penaltyFreeAmount: 0,
        penaltyExposedAmount: 10000,
      },
    });
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map([
        ["ira1", 10000],
        ["hsa1", 10000],
      ]),
    });
    const expected =
      10000 * EARLY_WITHDRAWAL_PENALTY_RATE +
      10000 * HSA_NON_MEDICAL_PENALTY_RATE;
    expect(result.penaltyCost).toBeCloseTo(expected, 2);
    expect(result.penalizedAmount).toBe(20000);
    expect(result.byKey.size).toBe(2);
  });

  it("ignores an account with no withdrawal recorded at all", () => {
    const exposure = makeExposure({
      k1: {
        category: "ira",
        penaltyFreeAmount: 0,
        penaltyExposedAmount: 50000,
      },
    });
    const result = computeEarlyWithdrawalPenalty({
      exposure,
      withdrawnByKey: new Map(),
    });
    expect(result.penaltyCost).toBe(0);
    expect(result.penalizedAmount).toBe(0);
  });
});

describe("a penalized Roth draw names the conversions in their clocks it takes", () => {
  // Owner born 1976, so 50 in 2026: under 59½, no Rule of 55.
  const key = (a: { name: string }) => a.name;
  const priced = (opts: {
    category: AccountCategory;
    balance: number;
    contributionBasis: number;
    conversionLayers: RothBasisState["conversionLayers"];
    take: number;
  }) => {
    const account = {
      name: "roth",
      category: opts.category,
      taxType: "taxFree",
      ownerPersonId: 1,
      ownerBirth: { year: 1976, month: 1 },
    };
    const exposure = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [account],
      indBalance: new Map([["roth", opts.balance]]),
      indKey: key,
      indBasis: new Map([
        [
          "roth",
          {
            contributionBasis: opts.contributionBasis,
            conversionLayers: opts.conversionLayers,
            sourceYear: 2026,
            isSeeded: false,
            stale: false,
          },
        ],
      ]),
    });
    return {
      byKey: computeEarlyWithdrawalPenalty({
        exposure,
        withdrawnByKey: new Map([["roth", opts.take]]),
      }).byKey.get("roth"),
      draw: penalizedDraw(exposure.byKey.get("roth")!, opts.take),
    };
  };
  const layers = [
    { year: 2018, amount: 10_000 },
    { year: 2024, amount: 20_000 },
  ];

  it("a Roth IRA: contributions and 2018's seasoned conversion come out free; 10,000 of 2024's is penalized", () => {
    // 50,000 held: contributions 5,000 and 2018's 10,000 are penalty-free.
    // Taking 25,000 reaches 10,000 into 2024's conversion, still in its clock.
    const { byKey, draw } = priced({
      category: "ira",
      balance: 50_000,
      contributionBasis: 5_000,
      conversionLayers: layers,
      take: 25_000,
    });
    expect(draw).toEqual({
      amount: 10_000,
      conversions: [{ year: 2024, taken: 10_000 }],
    });
    expect(byKey).toMatchObject({
      penalizedAmount: 10_000,
      penaltyCost: 1_000,
    });
  });

  it("a Roth IRA past its conversions: all of 2024's and 5,000 of growth are penalized", () => {
    const { draw } = priced({
      category: "ira",
      balance: 50_000,
      contributionBasis: 5_000,
      conversionLayers: layers,
      take: 40_000,
    });
    expect(draw).toEqual({
      amount: 25_000,
      conversions: [{ year: 2024, taken: 20_000 }],
    });
  });

  it("a Roth 401(k) (ret/W5's draw): its 2,000 basis portion all comes from 2024's conversion", () => {
    const { draw } = priced({
      category: "401k",
      balance: 100_000,
      contributionBasis: 0,
      conversionLayers: [{ year: 2024, amount: 20_000 }],
      take: 10_000,
    });
    expect(draw).toEqual({
      amount: 10_000,
      conversions: [{ year: 2024, taken: 2_000 }],
    });
  });

  it("a draw inside the penalty-free basis has no penalized draw", () => {
    const { draw } = priced({
      category: "ira",
      balance: 50_000,
      contributionBasis: 5_000,
      conversionLayers: layers,
      take: 15_000,
    });
    expect(draw).toBeUndefined();
  });
});
