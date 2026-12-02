/**
 * IRMAA in the budget or on top of it (`irmaaOnTopOfBudget`). In the budget
 * nothing moves; on top, a need-sized year's need rises by the surcharge
 * once the two-year lookback exists. It never enters projectedExpenses or
 * taxCost.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  EngineDecumulationYear,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";

// Ann 78 and Bo 75, born 1948 and 1951.
const annAndBo = [
  {
    personId: 1,
    personName: "Ann",
    birthYear: 1948,
    startAge: 70,
    annualAmount: 0,
  },
  {
    personId: 2,
    personName: "Bo",
    birthYear: 1951,
    startAge: 70,
    annualAmount: 0,
  },
];

// Ann 78 and Bo 75 draw enough Traditional to sit above the first tier.
const input = (
  overrides: Partial<ProjectionInput> = {},
  decumulation: Partial<ProjectionInput["decumulationDefaults"]> = {},
) =>
  household(
    [
      acct("Ann 401k", "401k", 3000000, 1),
      acct("Bo 401k", "401k", 3000000, 2),
      acct("Cash", "brokerage", 500000, 1, "afterTax"),
    ],
    {
      annualExpenses: 400000,
      decumulationAnnualExpenses: 400000,
      enableIrmaaAwareness: true,
      socialSecurityEntries: annAndBo,
      perPersonBirthYears: [1948, 1951],
      ...overrides,
    },
    decumulation,
  );
const years = (i: ProjectionInput) =>
  calculateProjection(i).projectionByYear.filter(
    (y): y is EngineDecumulationYear => y.phase === "decumulation",
  );

describe("IRMAA on top of the budget", () => {
  const inBudget = years(input());
  const onTop = years(input({ irmaaOnTopOfBudget: true }));

  it("in the budget (the default) pays nothing extra", () => {
    expect(inBudget[3]!.irmaaCost).toBeGreaterThan(0);
    expect(inBudget.every((y) => y.irmaaPaid === undefined)).toBe(true);
  });

  it("with the lookback known, the year's need rises by it, and everyone 65+ counts", () => {
    const y = onTop[3]!;
    expect(y.irmaaPaid).toBe(y.irmaaCost);
    expect(y.afterTaxNeed).toBeCloseTo(y.projectedExpenses + y.irmaaCost, 1);
    expect(y.targetWithdrawal).toBeGreaterThan(inBudget[3]!.targetWithdrawal);
    // Spending stays what the budget set; the portfolio paid the surcharge.
    expect(y.projectedExpenses).toBe(inBudget[3]!.projectedExpenses);
    expect(y.spending).toBeCloseTo(y.projectedExpenses, 0);
  });

  it("the first two years have no lookback: it lowers what's spent, not the need", () => {
    const y = onTop[0]!;
    expect(y.irmaaPaid).toBe(y.irmaaCost);
    expect(y.irmaaCost).toBeGreaterThan(0);
    expect(y.afterTaxNeed).toBe(inBudget[0]!.afterTaxNeed);
    expect(y.spending).toBeCloseTo(inBudget[0]!.spending - y.irmaaCost, 0);
  });

  it("with no lookback, the charge comes out of reinvested RMD money before Social Security's surplus", () => {
    // Both claimed at 150,000 a year against a 20,000 budget: year 0's
    // surplus is far past its tax and the charge read from its own MAGI,
    // and both RMDs are past the need too. The charge is taken back from
    // the RMD money first; Social Security's surplus is reinvested whole.
    const rich = {
      annualExpenses: 20000,
      decumulationAnnualExpenses: 20000,
      socialSecurityEntries: annAndBo.map((p) => ({
        ...p,
        annualAmount: 150000,
      })),
    };
    const kept = years(input(rich))[0]!;
    const paid = years(input({ ...rich, irmaaOnTopOfBudget: true }))[0]!;
    expect(paid.irmaaPaid).toBeGreaterThan(0);
    expect(paid.unmetNeed ?? 0).toBe(0);
    expect(paid.spending).toBeCloseTo(paid.projectedExpenses, 1);
    expect(kept.reinvested.rmd).toBeGreaterThan(paid.irmaaPaid!);
    expect(paid.reinvested.rmd).toBeCloseTo(
      kept.reinvested.rmd - paid.irmaaPaid!,
      1,
    );
    expect(paid.reinvested.socialSecurity).toBeCloseTo(
      kept.reinvested.socialSecurity,
      1,
    );
  });

  it("with no lookback, RMD money past the need pays the charge before it is reinvested", () => {
    // No Social Security; a 20,000 budget against both RMDs (over 250,000):
    // the RMD's excess is far past the charge read from year 0's own MAGI.
    const small = { annualExpenses: 20000, decumulationAnnualExpenses: 20000 };
    const kept = years(input(small))[0]!;
    const paid = years(input({ ...small, irmaaOnTopOfBudget: true }))[0]!;
    expect(paid.irmaaPaid).toBeGreaterThan(0);
    expect(paid.unmetNeed ?? 0).toBe(0);
    expect(paid.spending).toBeCloseTo(kept.spending, 1);
    expect(paid.spending).toBeCloseTo(paid.projectedExpenses, 1);
    expect(paid.reinvested.rmd).toBeCloseTo(
      kept.reinvested.rmd - paid.irmaaPaid!,
      1,
    );
    expect(paid.rmdExcessAmount).toBe(paid.reinvested.rmd);
  });

  it("with no lookback and RMD money spent, the charge comes out of that money, not the budget", () => {
    const small = {
      annualExpenses: 20000,
      decumulationAnnualExpenses: 20000,
      irmaaOnTopOfBudget: true,
    };
    const spend = { rmdExcessHandling: "spend" as const };
    const reinvest = years(input(small))[0]!;
    const spent = years(input(small, spend))[0]!;
    // Spent RMD money isn't reinvested, so the charge comes out of it as
    // spent: the year spends the budget and the excess less the charge.
    expect(spent.reinvested.rmd).toBe(0);
    expect(spent.rmdExcessAmount).toBeCloseTo(
      reinvest.rmdExcessAmount + reinvest.irmaaPaid!,
      1,
    );
    expect(spent.spending).toBeCloseTo(
      spent.projectedExpenses + spent.rmdExcessAmount - spent.irmaaPaid!,
      1,
    );
  });

  it("stays out of taxCost: the optimizer's netCost can't count it twice", () => {
    const y = onTop[3]!;
    const rate = inBudget[3]!.taxCost / inBudget[3]!.totalWithdrawal;
    expect(y.taxCost / y.totalWithdrawal).toBeLessThan(rate + 0.02);
    expect(y.taxCost).toBeLessThan(y.totalWithdrawal);
    expect(y.taxCost).toBeLessThan(inBudget[3]!.taxCost + y.irmaaCost);
  });

  it("a withdrawal-sized year keeps the strategy's amount; IRMAA comes out of what it delivers", () => {
    const strategy = {
      withdrawalStrategy: "vpw" as const,
      strategyParams: {},
    };
    const fixedIn = years(input({}, strategy))[3]!;
    const fixedOn = years(input({ irmaaOnTopOfBudget: true }, strategy))[3]!;
    expect(fixedIn.withdrawalSized).toBe(true);
    expect(fixedOn.targetWithdrawal).toBe(fixedIn.targetWithdrawal);
    expect(fixedOn.spending).toBeCloseTo(
      fixedIn.spending - fixedOn.irmaaCost,
      0,
    );
    expect(fixedOn.rmdExcessAmount).toBe(fixedIn.rmdExcessAmount);
  });

  it("a withdrawal-sized year pays the charge before reinvesting RMD money: spending + charge + reinvested is what it had", () => {
    // 1% of the portfolio, held at that first amount: the RMDs pass it.
    const strategy = {
      withdrawalStrategy: "constant_percentage" as const,
      strategyParams: {
        constant_percentage: { withdrawalPercent: 0.01, floorPercent: 1 },
      },
    };
    const rows = years(input({ irmaaOnTopOfBudget: true }, strategy));
    const reinvesting = rows.filter(
      (y) => y.year >= 2028 && y.rmdExcessAmount > 0 && (y.irmaaPaid ?? 0) > 0,
    );
    expect(reinvesting.length).toBeGreaterThan(0);
    for (const y of reinvesting) {
      expect(y.unmetNeed ?? 0).toBe(0);
      expect(y.spending).toBeCloseTo(y.afterTaxNeed + y.ssIncome, 1);
      expect(y.spending + y.irmaaPaid! + y.rmdExcessAmount).toBeCloseTo(
        y.deliveredAfterTax! + y.ssIncome,
        1,
      );
    }
  });

  it("running out shows as unmet need", () => {
    const short = years(
      household(
        [
          acct("Ann 401k", "401k", 900000, 1),
          acct("Bo 401k", "401k", 900000, 2),
        ],
        {
          annualExpenses: 420000,
          decumulationAnnualExpenses: 420000,
          enableIrmaaAwareness: true,
          irmaaOnTopOfBudget: true,
          projectionEndYear: 2041,
          socialSecurityEntries: annAndBo,
          perPersonBirthYears: [1948, 1951],
        },
      ),
    );
    expect(short.some((y) => (y.unmetNeed ?? 0) > 0)).toBe(true);
  });

  it("a year with nothing to spend pays none of the surcharge: it's unmet need, not spending below $0", () => {
    const short = years(
      household(
        [
          acct("Ann 401k", "401k", 900000, 1),
          acct("Bo 401k", "401k", 900000, 2),
        ],
        {
          annualExpenses: 420000,
          decumulationAnnualExpenses: 420000,
          enableIrmaaAwareness: true,
          irmaaOnTopOfBudget: true,
          projectionEndYear: 2041,
          socialSecurityEntries: annAndBo,
          perPersonBirthYears: [1948, 1951],
        },
      ),
    );
    expect(short.every((y) => y.spending >= 0)).toBe(true);
    // 2030 reads 2028's MAGI but delivers nothing and has no Social
    // Security: the surcharge is still charged on top, and the whole of it
    // joins the year's unmet need.
    const y = short.find((r) => r.year === 2030)!;
    expect(y.irmaaCost).toBeGreaterThan(0);
    expect(y.deliveredAfterTax).toBe(0);
    expect(y.irmaaPaid).toBe(y.irmaaCost);
    expect(y.spending).toBe(0);
    expect(y.unmetNeed).toBe(y.afterTaxNeed);
    expect(y.afterTaxNeed).toBeCloseTo(y.projectedExpenses + y.irmaaCost, 2);
  });

  it("the surcharge is computed and paid with the awareness switch off", () => {
    const off = years(
      input({ enableIrmaaAwareness: false, irmaaOnTopOfBudget: true }),
    );
    expect(off[3]!.irmaaCost).toBe(onTop[3]!.irmaaCost);
    expect(off[3]!.irmaaPaid).toBe(off[3]!.irmaaCost);
    const inBudgetOff = years(input({ enableIrmaaAwareness: false }));
    expect(inBudgetOff[3]!.irmaaCost).toBeGreaterThan(0);
    expect(inBudgetOff[3]!.irmaaPaid).toBeUndefined();
  });
});
