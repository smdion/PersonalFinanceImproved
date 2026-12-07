/**
 * One-time expenses (`ProjectionInput.oneTimeExpenses`): after-tax money a year pays on top of its
 * spending, drawn from retirement money. Fictional households; see one-time-expenses.ts.
 */
import { assert, describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import { oneTimeExpenseDraw } from "@/lib/pure/engine/one-time-expenses";
import { assessPlan } from "@/lib/pure/retirement/plan-outcome";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";
import { engineHousehold } from "../../fixtures/answer-key-household";
import {
  annRoth,
  couple,
  portfolioRoth,
  portfolioSavingSpecs,
} from "../fixtures/gap-year-couple";

const rowOf = (input: ProjectionInput, y: number) =>
  calculateProjection(input).projectionByYear.find((r) => r.year === y)!;
const working = (input: ProjectionInput, y: number) => {
  const row = rowOf(input, y);
  assert(row.phase === "accumulation");
  return row;
};
const retired = (input: ProjectionInput, y: number) => {
  const row = rowOf(input, y);
  assert(row.phase === "decumulation");
  return row;
};
const house = (year: number, amount = 25000) => [
  { year, amount, label: "House" },
];

describe("a working year's one-time expense", () => {
  // Ann and Bo both work in 2029 (couple()). Ann's Roth IRA is all her contributions and Bo's
  // brokerage is all basis, so a draw from either owes no tax or penalty: the draw is the
  // expense, $25,000. It comes out before the year's 5% growth, so the year ends
  // $25,000 × 1.05 = $26,250 lower. Worked by hand (independent).
  it("is drawn from retirement money before growth, at no tax from untaxed money", () => {
    const without = working(couple(), 2029);
    const withExpense = working(couple({ oneTimeExpenses: house(2029) }), 2029);
    expect(withExpense.oneTimeExpense).toEqual({
      need: 25000,
      withdrawal: 25000,
      taxCost: 0,
      unmetNeed: 0,
    });
    expect(withExpense.gapDraw).toBeUndefined();
    expect(
      without.retirementBalance - withExpense.retirementBalance,
    ).toBeCloseTo(26250, 2);
    // The year before is untouched.
    expect(
      working(couple({ oneTimeExpenses: house(2029) }), 2028).retirementBalance,
    ).toBe(working(couple(), 2028).retirementBalance);
  });

  it("a year with none carries no one-time expense", () => {
    expect(
      working(couple({ oneTimeExpenses: house(2029) }), 2030).oneTimeExpense,
    ).toBeUndefined();
  });

  it("money locked until 59½ can't pay it: an unmet need that fails the plan", () => {
    const locked = couple({ oneTimeExpenses: house(2028) }, [
      acct("Ann 401k", "401k", 400000, 1),
    ]);
    const row = working(locked, 2028);
    expect(row.oneTimeExpense?.unmetNeed).toBeGreaterThan(0);
    const outcome = assessPlan(calculateProjection(locked));
    expect(outcome.succeeded).toBe(false);
    expect(outcome.failureYear).toBe(2028);
    expect(outcome.failureReason).toBe("shortfall");
  });
});

describe("a gap year's one-time expense", () => {
  // The gap-year Portfolio saving case (gap-year-draw.test.ts): Bo's pay leaves $13,410 after
  // $30,000 spending, over his $6,000 saving. A $10,000 expense is drawn, not taken from the
  // saving.
  const run = (oneTimeExpenses?: ProjectionInput["oneTimeExpenses"]) =>
    working(
      couple(
        {
          contributionSpecs: portfolioSavingSpecs,
          annualExpenses: 30000,
          ...(oneTimeExpenses ? { oneTimeExpenses } : {}),
        },
        [
          annRoth(),
          acct("Bo Brokerage", "brokerage", 400000, 2, "afterTax"),
          portfolioRoth,
        ],
      ),
      2031,
    );

  it("keeps the year's Portfolio saving and its spending need", () => {
    const without = run();
    const withExpense = run(house(2031, 10000));
    const saved = (row: typeof without) =>
      row.individualAccountBalances.find((a) => a.name === "Bo Portfolio Roth")
        ?.contribution;
    expect(saved(withExpense)).toBe(6000);
    expect(withExpense.totalEmployee).toBe(without.totalEmployee);
    expect(
      withExpense.warnings.some((w) => w.includes("Portfolio saving")),
    ).toBe(false);
    expect(withExpense.gapDraw?.need).toBe(without.gapDraw?.need);
    expect(withExpense.gapDraw?.withdrawal).toBe(without.gapDraw?.withdrawal);
    expect(withExpense.oneTimeExpense).toEqual({
      need: 10000,
      withdrawal: 10000,
      taxCost: 0,
      unmetNeed: 0,
    });
  });

  it("is paid when the household doesn't draw in gap years; only the spending is cut", () => {
    const input = couple({
      gapYearDraws: false,
      oneTimeExpenses: house(2031, 10000),
    });
    const row = working(input, 2031);
    assert(row.gapDraw);
    expect(row.gapDraw.withdrawal).toBe(0);
    expect(row.gapDraw.unmetNeed).toBe(0);
    expect(row.gapDraw.spendingCut).toBe(row.gapDraw.need);
    expect(row.oneTimeExpense).toEqual({
      need: 10000,
      withdrawal: 10000,
      taxCost: 0,
      unmetNeed: 0,
    });
    expect(assessPlan(calculateProjection(input)).succeeded).toBe(true);
  });
});

it("in a working year whose RMD forces out more than the draw asked, the expense's tax is its own withdrawal's part", () => {
  // Single, born 1953, works to 2030 on $100,000; a $265,000 Traditional IRA owes a $10,000
  // RMD in 2026, taxed $2,200 at 22% on top of the pay. A $1,000 expense asks for
  // 1,000 ÷ (1 − 0.22) = $1,282.05; the RMD forces out $10,000. The rest and its tax stay the
  // year's: the expense's tax is 2,200 × 1,282.05 / 10,000 = $282.05, not all $2,200.
  const input = {
    ...engineHousehold({
      status: "Single",
      people: [{ birthYear: 1953, job: { salary: 100_000, lastYear: 2030 } }],
      traditionalIra: 265_000,
      spending: 30_000,
      endYear: 2032,
    }),
    oneTimeExpenses: [{ year: 2026, amount: 1000 }],
  };
  expect(working(input, 2026).oneTimeExpense).toEqual({
    need: 1000,
    withdrawal: 1282.05,
    taxCost: 282.05,
    unmetNeed: 0,
  });
});

it("a retirement year doesn't charge a one-time expense, and the run names it", () => {
  // Ann is retired (household()): the year's draw is its spending's alone.
  const accounts = [acct("Ann IRA", "ira", 900000, 1)];
  const without = calculateProjection(household(accounts));
  const result = calculateProjection(
    household(accounts, { oneTimeExpenses: house(2027, 15000) }),
  );
  expect(result.projectionByYear).toEqual(without.projectionByYear);
  expect(
    retired(household(accounts, { oneTimeExpenses: house(2027, 15000) }), 2027)
      .oneTimeExpense,
  ).toBeUndefined();
  expect(result.unchargedOneTimeExpenses).toEqual([
    { ...house(2027, 15000)[0], reason: "retirementYear" },
  ]);
});

describe("the expense's part of a year's draw", () => {
  it("is its share of the need, of the withdrawal the need asked for and of that withdrawal's tax", () => {
    // Need $40,000 of which $10,000 is the expense: a quarter. The draw asked $50,000 and an
    // RMD forced $60,000 out; the forced $10,000 and its tax stay the year's. Tax $10,000 on
    // $60,000, so the asked $50,000's part is 10,000 × 50/60 = 8,333.33; a quarter, 2,083.33.
    expect(
      oneTimeExpenseDraw(10000, {
        need: 40000,
        targetWithdrawal: 50000,
        withdrawal: 60000,
        taxCost: 10000,
        delivered: 50000,
      }),
    ).toEqual({
      need: 10000,
      withdrawal: 12500,
      taxCost: 2083.33,
      unmetNeed: 0,
    });
  });

  it("with no forced excess, takes its share of all the tax", () => {
    expect(
      oneTimeExpenseDraw(10000, {
        need: 40000,
        targetWithdrawal: 50000,
        withdrawal: 50000,
        taxCost: 10000,
        delivered: 40000,
      }),
    ).toEqual({ need: 10000, withdrawal: 12500, taxCost: 2500, unmetNeed: 0 });
  });

  it("is paid first from what the draw delivers", () => {
    expect(
      oneTimeExpenseDraw(10000, {
        need: 40000,
        targetWithdrawal: 4000,
        withdrawal: 4000,
        taxCost: 0,
        delivered: 4000,
      }).unmetNeed,
    ).toBe(6000);
  });

  it("an empty draw pays none of it", () => {
    expect(
      oneTimeExpenseDraw(10000, {
        need: 10000,
        targetWithdrawal: 0,
        withdrawal: 0,
        taxCost: 0,
        delivered: 0,
      }),
    ).toEqual({ need: 10000, withdrawal: 0, taxCost: 0, unmetNeed: 10000 });
  });
});

it("a one-time expense dated outside the projection isn't charged, and the run names it", () => {
  const result = calculateProjection(
    couple({ oneTimeExpenses: [{ year: 2099, amount: 5000 }] }),
  );
  expect(result.projectionByYear.some((r) => r.oneTimeExpense)).toBe(false);
  expect(result.unchargedOneTimeExpenses).toEqual([
    { year: 2099, amount: 5000, reason: "outsideProjection" },
  ]);
});

it("a run with every one-time expense charged lists none uncharged", () => {
  const result = calculateProjection(couple({ oneTimeExpenses: house(2029) }));
  expect(result.unchargedOneTimeExpenses).toBeUndefined();
});
