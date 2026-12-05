/**
 * Answer key, a followed job's federally taxable other pay counts in its
 * wages (`otherWagesByPerson`): year 0's amount as a share of the earner's
 * salary, so it grows with raises and stops with the pay. It is wages only:
 * never a contribution base, take-home or the recorded salary. Each figure
 * is worked by hand beside it from the decided rule and the invented
 * household; none is read from `src/`.
 *
 * Household (`tests/pure/fixtures/two-person-household.ts`): Ann 78 (born
 * 1948), Bo 65 (born 1961), MFJ; flat 0% returns, no inflation and no Social
 * Security. Ann's Traditional IRA of 1,000,000 owes the year's whole RMD:
 * 1,000,000 ÷ 24.1 = 41,493.78 (Pub 590-B Table II). Brackets 10% to a top,
 * then 30%, no deduction, so a year's tax reads by hand.
 */
import { describe, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  EngineYearProjection,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";

const IRA = () => [acct("Traditional IRA", "ira", 1_000_000, 1)];

/** Two brackets, 10% to `top` then 30%, and no standard deduction. */
function bands(top: number): Partial<ProjectionInput["decumulationDefaults"]> {
  return {
    distributionTaxRates: {
      ...household([]).decumulationDefaults.distributionTaxRates,
      taxBrackets: [
        { threshold: 0, baseWithholding: 0, rate: 0.1 },
        { threshold: top, baseWithholding: top / 10, rate: 0.3 },
      ],
      standardDeduction: undefined,
    },
  };
}

function row(ys: EngineYearProjection[], year: number) {
  const y = ys.find((r) => r.year === year);
  if (!y) throw new Error(`no ${year} row`);
  return y;
}

describe("answer key: a working year 0's wages count the followed job's other pay", () => {
  // As of March 7 Ann works on to 2035 at 120,000 a year with no saving, and
  // her job pays 6,000 a year of taxable other pay (shift pay). Spending is
  // inside pay, so the year draws only Ann's RMD, 41,493.78. Brackets 10% to
  // 150,000. The year's wages are 120,000 + 6,000 = 126,000. The RMD's tax
  // stacks on them: 10% × (150,000 − 126,000) = 2,400, then 30% ×
  // (167,493.78 − 150,000) = 5,248.13: 7,648.13. Its money past the need and
  // that tax is reinvested: 41,493.78 − 7,648.13 = 33,845.65. Without the
  // other pay it is 35,045.65 (engine/Y0W-working-rmd).
  it("engine/OTHER-PAY-working [ENG-05] the RMD's tax stacks on 126,000 of wages: 33,845.65 reinvested", () => {
    const y = row(
      calculateProjection(
        household(
          IRA(),
          {
            retirementYear: 2035,
            currentSalary: 120_000,
            salaryPersonId: 1,
            otherWagesByPerson: { 1: 6_000 },
            decumulationAnnualExpenses: 40_000,
          },
          bands(150_000),
        ),
      ).projectionByYear,
      2026,
    );
    if (y.phase !== "accumulation") throw new Error("2026 isn't working");
    cents(
      {
        rmd: y.rmd?.amount ?? Number.NaN,
        excess: y.rmd?.excessAmount ?? Number.NaN,
      },
      { rmd: 41_493.78, excess: 33_845.65 },
      0.01,
    );
  });
});

describe("answer key: a split year 0's wages count each earner's other pay", () => {
  // As of March 20 (March is gone), year 0 has 9 months left, April–December;
  // January–March are before the plan. The household retires in 2026. Ann
  // (120,000 a year, 12,000 other pay: a 10% share) works April–September, 6
  // months; Bo (60,000, 12,000 other pay: a 20% share) works April–June, 3.
  // The retired months, October–December, spend 40,000 × 3/12 = 10,000,
  // which the RMD covers, so the draw is the RMD, 41,493.78. Brackets 10% to
  // 150,000.
  // Work months' pay: Ann 60,000, Bo 15,000 (75,000, unchanged by other
  // pay); their other pay: Ann 6,000, Bo 3,000. Each earner's part runs at
  // their own rate over the months they worked of the year: Ann 66,000 × 9/6
  // = 99,000, Bo 18,000 × 6/3 = 36,000: 135,000 of wages. The draw's tax
  // stacks on them: 10% × 15,000 = 1,500, then 30% × (176,493.78 − 150,000)
  // = 7,948.13: 9,448.13. Weighted by salary alone (Ann 60,000 × 9/6, Bo
  // 15,000 × 6/3: 120,000 of 75,000) the 84,000 would read 134,400, a tax of
  // 9,328.13; with no other pay, 120,000 and 6,448.13.
  it("engine/OTHER-PAY-split [ENG-05] two earners' other pay at their own shares: the RMD's tax 9,448.13", () => {
    const y = row(
      calculateProjection(
        household(
          IRA(),
          {
            retirementYear: 2026,
            currentSalary: 180_000,
            salaryByPerson: { 1: 120_000, 2: 60_000 },
            otherWagesByPerson: { 1: 12_000, 2: 12_000 },
            decumulationAnnualExpenses: 40_000,
            asOfDate: new Date(2026, 2, 20),
            retirementYearWorkMonths: { 1: 6, 2: 3 },
          },
          bands(150_000),
        ),
      ).projectionByYear,
      2026,
    );
    if (y.phase !== "decumulation") throw new Error("2026 isn't retired");
    cents(
      {
        draw: y.totalTraditionalWithdrawal,
        pay: y.workPay?.total ?? Number.NaN,
        tax: y.taxCost,
      },
      { draw: 41_493.78, pay: 75_000, tax: 9_448.13 },
      0.01,
    );
  });

  // engine/Y0W-zero-months with 12,000 of other pay each (Ann 10%, Bo 20%)
  // and brackets 10% to 100,000. Ann has 0 work months: her January–March
  // count (120,000 + 12,000) × 3/12 = 33,000. Bo's April–June pay 15,000 and
  // other pay 3,000 run over his 6 months: 36,000. Wages 69,000; the RMD's
  // tax: 10% × 31,000 = 3,100, then 30% × (110,493.78 − 100,000) = 3,148.13:
  // 6,248.13. Without other pay, 60,000 and 4,448.13.
  it("engine/OTHER-PAY-zero-months [ENG-05] an earner with 0 work months counts other pay before the plan: 6,248.13", () => {
    const y = row(
      calculateProjection(
        household(
          IRA(),
          {
            retirementYear: 2026,
            currentSalary: 180_000,
            salaryByPerson: { 1: 120_000, 2: 60_000 },
            otherWagesByPerson: { 1: 12_000, 2: 12_000 },
            decumulationAnnualExpenses: 40_000,
            asOfDate: new Date(2026, 2, 20),
            retirementYearWorkMonths: { 1: 0, 2: 3 },
          },
          bands(100_000),
        ),
      ).projectionByYear,
      2026,
    );
    if (y.phase !== "decumulation") throw new Error("2026 isn't retired");
    cents(
      {
        draw: y.totalTraditionalWithdrawal,
        pay: y.workPay?.total ?? Number.NaN,
        tax: y.taxCost,
      },
      { draw: 41_493.78, pay: 15_000, tax: 6_248.13 },
      0.01,
    );
  });
});
