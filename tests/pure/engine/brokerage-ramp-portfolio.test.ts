/**
 * The brokerage ramp is Portfolio saving (DESIGN § What Portfolio money may
 * and may not affect): it lands in the Portfolio brokerages, a projected one
 * when the household has none, and never in a Retirement brokerage.
 * The gap-year couple (Ann and Bo, 50 in 2026; Ann retires in 2030, Bo in
 * 2035) with a $1,000 ramp: $3,000 in 2029, a year both work. Fictional.
 */
import { assert, describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import { declareOpeningParts } from "@/lib/pure/engine/opening-state";
import type {
  EngineYearProjection,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import {
  toSimpleTaxMode,
  type SimpleTaxModeParts,
} from "@/lib/pure/tax/simple-tax-mode";
import {
  isOverflowTarget,
  isRetirementMoney,
} from "@/lib/config/account-types";
import { PROJECTED_RETIREMENT_BROKERAGE_LABEL } from "@/lib/config/display-labels";
import { acct } from "../fixtures/two-person-household";
import { annRoth, couple } from "../fixtures/gap-year-couple";
import { makeAccumulationDefaults } from "../fixtures/engine-fixtures";

const RAMP = { brokerageContributionRamp: 1000 };
const PROJECTED_PORTFOLIO = "Portfolio Brokerage (projected)";
const boPortfolio = () => ({
  ...acct("Bo Portfolio", "brokerage", 20000, 2, "afterTax"),
  parentCategory: "Portfolio",
});

const years = (input: ProjectionInput) =>
  calculateProjection(input).projectionByYear;
const at = (rows: EngineYearProjection[], year: number) =>
  rows.find((r) => r.year === year)!;
/** The year's brokerage slices of Portfolio money, or of Retirement money. */
const brokerageSlices = (row: EngineYearProjection, portfolio: boolean) =>
  row.sliceTotals.filter(
    (s) =>
      isOverflowTarget(s.category) &&
      isRetirementMoney(s.parentCategory) !== portfolio,
  );
const rampInto = (row: EngineYearProjection, portfolio: boolean) =>
  brokerageSlices(row, portfolio).reduce(
    (sum, s) => sum + (s.rampContribution ?? 0),
    0,
  );
const declaredNames = (input: ProjectionInput) =>
  declareOpeningParts(input.individualAccounts, input).map((p) => p.name);

const simpleParts: SimpleTaxModeParts = {
  retirementBuckets: {
    preTax: 0,
    taxFree: 400000,
    hsa: 0,
    afterTax: 400000,
    afterTaxBasis: 400000,
  },
  defaults: {
    baseYearContributions: {
      "401k": 0,
      "403b": 0,
      hsa: 0,
      ira: 0,
      brokerage: 0,
    },
    baseYearEmployerMatch: {
      "401k": 0,
      "403b": 0,
      hsa: 0,
      ira: 0,
      brokerage: 0,
    },
    employerMatchRateByCategory: {
      "401k": 0,
      "403b": 0,
      hsa: 0,
      ira: 0,
      brokerage: 0,
    },
    accountSplits: { "401k": 0, "403b": 0, hsa: 0, ira: 0, brokerage: 0 },
    taxSplits: {},
  },
};

describe("the brokerage ramp lands in Portfolio money", () => {
  it("with a Retirement brokerage only, it lands in a projected Portfolio brokerage and retirement money doesn't move", () => {
    const withRamp = years(couple(RAMP));
    const without = years(couple());
    const row = at(withRamp, 2029);
    expect(row.brokerageRampContribution).toBe(3000);
    expect(rampInto(row, true)).toBe(3000);
    expect(rampInto(row, false)).toBe(0);
    expect(row.retirementBalance).toBe(at(without, 2029).retirementBalance);
    // Every Portfolio dollar is the ramp and its growth.
    const portfolio = brokerageSlices(row, true).reduce(
      (sum, s) => sum + s.balance,
      0,
    );
    expect(row.allAccountsBalance).toBeCloseTo(
      at(without, 2029).allAccountsBalance + portfolio,
      2,
    );
    const part = row.individualAccountBalances.find(
      (ia) => ia.name === PROJECTED_PORTFOLIO,
    );
    expect(part?.parentCategory).toBe("Portfolio");
    // Hidden until it holds money: year 0 has no ramp.
    expect(
      at(withRamp, 2026).individualAccountBalances.some(
        (ia) => ia.name === PROJECTED_PORTFOLIO,
      ),
    ).toBe(false);
  });

  it("with a real Portfolio brokerage, it lands there and no projected one is declared", () => {
    const input = couple(RAMP, [
      annRoth(),
      acct("Bo Brokerage", "brokerage", 400000, 2, "afterTax"),
      boPortfolio(),
    ]);
    expect(declaredNames(input)).not.toContain(PROJECTED_PORTFOLIO);
    const row = at(years(input), 2029);
    expect(
      row.individualAccountBalances.find((ia) => ia.name === "Bo Portfolio")
        ?.rampContribution,
    ).toBe(3000);
    expect(rampInto(row, false)).toBe(0);
  });

  it("with no brokerage at all, overflow still goes to the projected Retirement brokerage and the ramp to the projected Portfolio one", () => {
    const input = couple(
      {
        ...RAMP,
        accumulationDefaults: makeAccumulationDefaults({
          contributionRate: 0.5,
          accountSplits: { "401k": 1, "403b": 0, hsa: 0, ira: 0, brokerage: 0 },
          taxSplits: { "401k": 1, ira: 1 },
        }),
      },
      [annRoth()],
    );
    expect(declaredNames(input)).toEqual(
      expect.arrayContaining([
        PROJECTED_RETIREMENT_BROKERAGE_LABEL,
        PROJECTED_PORTFOLIO,
      ]),
    );
    const row = at(years(input), 2029);
    assert(row.phase === "accumulation");
    expect(row.overflowToBrokerage).toBeGreaterThan(0);
    const overflowInto = (portfolio: boolean) =>
      brokerageSlices(row, portfolio).reduce(
        (sum, s) => sum + (s.overflowContribution ?? 0),
        0,
      );
    expect(overflowInto(false)).toBeCloseTo(row.overflowToBrokerage, 2);
    expect(overflowInto(true)).toBe(0);
    expect(rampInto(row, true)).toBe(3000);
    expect(rampInto(row, false)).toBe(0);
  });

  it("with no accounts entered, it lands in the projected Portfolio brokerage", () => {
    const row = at(years(couple(RAMP, [])), 2029);
    expect(rampInto(row, true)).toBe(3000);
    expect(rampInto(row, false)).toBe(0);
  });

  it.each([
    [
      "without",
      [annRoth(), acct("Bo Brokerage", "brokerage", 400000, 2, "afterTax")],
    ],
    [
      "with",
      [
        annRoth(),
        acct("Bo Brokerage", "brokerage", 400000, 2, "afterTax"),
        boPortfolio(),
      ],
    ],
  ])(
    "Simple tax mode saves no ramp, %s a Portfolio brokerage",
    (_, accounts) => {
      for (const row of years(
        toSimpleTaxMode(couple(RAMP, accounts), simpleParts),
      ))
        expect(row.brokerageRampContribution).toBe(0);
    },
  );

  it("with no ramp, no projected Portfolio brokerage is declared", () => {
    expect(declaredNames(couple())).not.toContain(PROJECTED_PORTFOLIO);
    expect(declaredNames(couple({}, []))).not.toContain(PROJECTED_PORTFOLIO);
  });

  it("in decumulation it is reported on the Portfolio brokerage and moves no balance", () => {
    const rows = years(couple(RAMP));
    const row = at(rows, 2037);
    assert(row.phase === "decumulation");
    expect(row.brokerageRampContribution).toBeGreaterThan(0);
    const [slice] = brokerageSlices(row, true);
    const [before] = brokerageSlices(at(rows, 2036), true);
    assert(slice && before);
    expect(slice.contribution).toBe(row.brokerageRampContribution);
    expect(slice.balance).toBeCloseTo(
      before.balance + slice.growth - slice.withdrawal,
      2,
    );
    expect(rampInto(row, false)).toBe(0);
  });

  it("a Portfolio lump sum with no Portfolio brokerage lands in the projected Portfolio brokerage, with or without the ramp", () => {
    const lumpSum = (ramp: Partial<ProjectionInput>) =>
      couple({
        ...ramp,
        accumulationOverrides: [
          {
            year: 2028,
            lumpSums: [
              {
                amount: 10000,
                targetAccount: "brokerage",
                targetParentCategory: "Portfolio",
              },
            ],
          },
        ],
      });
    // Never the Retirement brokerage: the one projected Portfolio
    // brokerage takes it, the ramp's too.
    const balanceOf = (input: ProjectionInput, name: string) =>
      at(years(input), 2028).individualAccountBalances.find(
        (ia) => ia.name === name,
      )?.balance ?? 0;
    expect(balanceOf(lumpSum({}), "Bo Brokerage")).toBe(
      balanceOf(couple(), "Bo Brokerage"),
    );
    expect(balanceOf(lumpSum({}), PROJECTED_PORTFOLIO)).toBeGreaterThan(10000);
    expect(balanceOf(lumpSum(RAMP), "Bo Brokerage")).toBe(
      balanceOf(couple(RAMP), "Bo Brokerage"),
    );
  });

  it("a year with saving stopped saves no ramp", () => {
    const row = at(years(couple({ ...RAMP, gapYearStopSaving: true })), 2031);
    assert(row.phase === "accumulation");
    expect(row.savingStopped).toBe(true);
    expect(row.brokerageRampContribution).toBe(0);
    expect(rampInto(row, true)).toBe(0);
  });
});
