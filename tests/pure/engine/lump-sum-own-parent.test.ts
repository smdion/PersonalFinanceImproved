/**
 * A lump sum is its parent's money (`targetParentCategory`, unset:
 * Retirement's): it lands only in its own parent's parts of its category and
 * tax type, and a parent with none gets a projected part of its own at the
 * start (`declareOpeningParts`). Money never crosses parents.
 */
import { describe, expect, it } from "vitest";
import { declareOpeningParts } from "@/lib/pure/engine/opening-state";
import {
  lumpSumParts,
  lumpSumTargetOf,
  type RunLumpSum,
} from "@/lib/pure/engine/lump-sum-targets";
import { toSimpleTaxMode } from "@/lib/pure/tax/simple-tax-mode";
import { applyLumpSums } from "@/lib/pure/engine/projection-year-handlers/lump-sum";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import type {
  ProjectionContext,
  ProjectionLoopState,
} from "@/lib/pure/engine/projection-year-handlers/types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import type { LumpSum } from "@/lib/pure/engine/types";
import {
  makeAccumulationDefaults,
  makeIndividualAccount,
} from "../fixtures/engine-fixtures";
import { acct, household } from "../fixtures/two-person-household";

const zeroes = { "401k": 0, "403b": 0, hsa: 0, ira: 0, brokerage: 0 };
const flows = (
  lumpSums: LumpSum[],
  extra: Partial<Parameters<typeof declareOpeningParts>[1]> = {},
  phase: "accumulation" | "decumulation" = "accumulation",
): Parameters<typeof declareOpeningParts>[1] => ({
  accumulationDefaults: makeAccumulationDefaults({ contributionRate: 0 }),
  employerMatchRateByCategory: zeroes,
  accumulationOverrides:
    phase === "accumulation" ? [{ year: 2027, lumpSums }] : [],
  decumulationOverrides:
    phase === "decumulation" ? [{ year: 2050, lumpSums }] : [],
  ...extra,
});

const brokerageLumpSum: LumpSum = {
  amount: 10_000,
  targetAccount: "brokerage",
  targetParentCategory: "Portfolio",
};
const part = (
  name: string,
  category: IndividualAccountInput["category"],
  taxType: IndividualAccountInput["taxType"],
  parentCategory: string,
  ids: Partial<IndividualAccountInput> = {},
) =>
  makeIndividualAccount({
    name,
    category,
    taxType,
    parentCategory,
    startingBalance: 1000,
    ...ids,
  });
const retirementBrokerage = part(
  "Retirement brokerage",
  "brokerage",
  "afterTax",
  "Retirement",
);
const retirementIra = part("Ann IRA", "ira", "preTax", "Retirement");

/** Where a lump sum lands among the parts the run declares for it. */
function landsIn(ls: LumpSum, held: IndividualAccountInput[], f = flows([ls])) {
  const parts = declareOpeningParts(held, f);
  const run: RunLumpSum = { ...ls, target: lumpSumTargetOf(ls, parts) };
  return lumpSumParts(run, parts).map((p) => ({
    name: p.name,
    parentCategory: p.parentCategory,
    origin: p.origin,
  }));
}

const PROJECTED_PORTFOLIO_BROKERAGE = {
  name: "Portfolio Brokerage (projected)",
  parentCategory: "Portfolio",
  origin: "projected",
};

describe("a Brokerage-page lump sum with no Portfolio brokerage", () => {
  it("held beside only a Retirement brokerage, lands in the projected Portfolio brokerage", () => {
    expect(landsIn(brokerageLumpSum, [retirementBrokerage])).toEqual([
      PROJECTED_PORTFOLIO_BROKERAGE,
    ]);
  });

  it("with no brokerage held, lands in the projected Portfolio brokerage", () => {
    expect(landsIn(brokerageLumpSum, [retirementIra])).toEqual([
      PROJECTED_PORTFOLIO_BROKERAGE,
    ]);
  });

  it("with no accounts at all, lands in the projected Portfolio brokerage", () => {
    expect(landsIn(brokerageLumpSum, [])).toEqual([
      PROJECTED_PORTFOLIO_BROKERAGE,
    ]);
  });

  it("beside the ramp, the run declares one projected Portfolio brokerage for both", () => {
    const parts = declareOpeningParts(
      [retirementBrokerage],
      flows([brokerageLumpSum], { brokerageContributionRamp: 1000 }),
    );
    expect(
      parts.filter(
        (p) => p.origin === "projected" && p.parentCategory === "Portfolio",
      ),
    ).toHaveLength(1);
  });

  it("in a retirement year, lands in the projected Portfolio brokerage", () => {
    expect(
      landsIn(
        brokerageLumpSum,
        [retirementBrokerage],
        flows([brokerageLumpSum], {}, "decumulation"),
      ),
    ).toEqual([PROJECTED_PORTFOLIO_BROKERAGE]);
  });
});

describe("a Retirement lump sum", () => {
  const iraLumpSum: LumpSum = {
    amount: 5000,
    targetAccount: "ira",
    taxType: "traditional",
  };

  it("into a category whose only part is Portfolio-parented, lands in a projected Retirement part", () => {
    const portfolioIra = part(
      "Ann Portfolio IRA",
      "ira",
      "preTax",
      "Portfolio",
    );
    expect(landsIn(iraLumpSum, [retirementBrokerage, portfolioIra])).toEqual([
      {
        name: "Retirement IRA (projected)",
        parentCategory: "Retirement",
        origin: "projected",
      },
    ]);
  });

  it("with a part of its own parent, lands there as before", () => {
    expect(landsIn(iraLumpSum, [retirementBrokerage, retirementIra])).toEqual([
      { name: "Ann IRA", parentCategory: "Retirement", origin: undefined },
    ]);
  });

  it("whose stored account is now Portfolio-parented, lands in its own parent's parts, not that account", () => {
    const reparented = part("Ann IRA", "ira", "preTax", "Portfolio", {
      performanceAccountId: 41,
    });
    const ls: LumpSum = { ...iraLumpSum, targetPerformanceAccountId: 41 };
    expect(lumpSumTargetOf(ls, [reparented])).toEqual({
      kind: "unresolved",
      reason: "accountGone",
    });
    expect(landsIn(ls, [retirementBrokerage, reparented])).toEqual([
      {
        name: "Retirement IRA (projected)",
        parentCategory: "Retirement",
        origin: "projected",
      },
    ]);
  });
});

describe("a name shared across parents", () => {
  it("picks the part of the lump sum's own parent", () => {
    const shared = "Vanguard Brokerage";
    const retirement = part(shared, "brokerage", "afterTax", "Retirement", {
      performanceAccountId: 51,
    });
    const portfolio = part(shared, "brokerage", "afterTax", "Portfolio", {
      performanceAccountId: 52,
    });
    const ls = { ...brokerageLumpSum, targetAccountName: shared };
    // The other parent's account comes first in the parts, both ways round.
    expect(landsIn(ls, [retirement, portfolio])).toEqual([
      { name: shared, parentCategory: "Portfolio", origin: undefined },
    ]);
    const retirementLumpSum: LumpSum = {
      amount: 10_000,
      targetAccount: "brokerage",
      targetAccountName: shared,
    };
    expect(landsIn(retirementLumpSum, [portfolio, retirement])).toEqual([
      { name: shared, parentCategory: "Retirement", origin: undefined },
    ]);
  });
});

const indKey = makeIndKey();

describe("an unresolved Portfolio lump sum", () => {
  it("is shared by balance over every Portfolio part, the projected one included, which takes a share only while every part is under $1", () => {
    const real = (startingBalance: number) =>
      part("Ann Portfolio", "brokerage", "afterTax", "Portfolio", {
        performanceAccountId: 61,
        startingBalance,
      });
    const ls: LumpSum = {
      ...brokerageLumpSum,
      amount: 100,
      targetAccountName: "Closed brokerage",
    };
    // Built by hand: the opening parts declare the projected brokerage only
    // when no Portfolio brokerage is held.
    const projected = part(
      "Portfolio Brokerage (projected)",
      "brokerage",
      "afterTax",
      "Portfolio",
      { origin: "projected", startingBalance: 0 },
    );
    const shares = (held: IndividualAccountInput) => {
      const parts = [retirementBrokerage, held, projected];
      const indBalance = new Map(
        parts.map((p) => [indKey(p), p.startingBalance]),
      );
      const ctx = {
        indAccounts: parts,
        indKey,
        lumpSumTargets: new Map([[ls, lumpSumTargetOf(ls, parts)]]),
        // eslint-disable-next-line no-restricted-syntax -- test-only stub for complex engine types
      } as unknown as ProjectionContext;
      // eslint-disable-next-line no-restricted-syntax -- test-only stub for complex engine types
      const state = { indBalance } as unknown as ProjectionLoopState;
      applyLumpSums([ls], ctx, state);
      return Object.fromEntries(
        parts
          .filter((p) => p.parentCategory === "Portfolio")
          .map((p) => [
            p.origin ?? "held",
            indBalance.get(indKey(p))! - p.startingBalance,
          ]),
      );
    };
    // $1,000 held: the balances alone split it, so the $0 projected part takes none.
    expect(shares(real(1000))).toEqual({ held: 100, projected: 0 });
    // 50¢ held, every part under $1: half by balance, half equally.
    expect(shares(real(0.5))).toEqual({ held: 75, projected: 25 });
  });
});

describe("lumpSumParts", () => {
  it("throws when the lump sum's parent holds no part to land in", () => {
    const run: RunLumpSum = {
      ...brokerageLumpSum,
      target: { kind: "unnamed" },
    };
    expect(() => lumpSumParts(run, [retirementBrokerage])).toThrow(
      "no part of its own parent",
    );
  });
});

describe("Simple tax mode", () => {
  it("keeps a lump sum by its own parent: Retirement and unset stay, Portfolio goes", () => {
    const input = household(
      [acct("Ann Brokerage", "brokerage", 400_000, 1, "afterTax")],
      {
        accumulationOverrides: [
          {
            year: 2027,
            lumpSums: [
              { amount: 1, targetAccount: "brokerage" },
              {
                amount: 2,
                targetAccount: "brokerage",
                targetParentCategory: "Retirement",
              },
              { ...brokerageLumpSum, amount: 3 },
            ],
          },
        ],
      },
    );
    const simple = toSimpleTaxMode(input, {
      retirementBuckets: {
        preTax: 0,
        taxFree: 0,
        hsa: 0,
        afterTax: 400_000,
        afterTaxBasis: 400_000,
      },
      defaults: {
        baseYearContributions: zeroes,
        baseYearEmployerMatch: zeroes,
        employerMatchRateByCategory: zeroes,
        accountSplits: zeroes,
        taxSplits: {},
      },
    });
    expect(
      simple.accumulationOverrides[0]!.lumpSums!.map((ls) => ls.amount),
    ).toEqual([1, 2]);
  });
});
