/**
 * Answer key, every year 0 counts the wages earned before the as-of day
 * (owner Q-Y0-KNOWN-WAGES, v0.11.2 Y0W), written before the fix as expected
 * failures. Each figure is worked by hand beside it from the decision's text
 * and the invented household; none is read from `src/`.
 *
 * The rule a split year 0 already follows (Q-Y0SPLIT-DRAWTAX (a), engine/Y0-split-rmd):
 * the months before the plan were worked too, so a draw's tax stacks on the
 * whole tax year's wages. Y0W holds it in every year 0: (1) a working or gap
 * year 0's draw, (2) a retired year 0 whose job ended before the plan, (3) an
 * earner with 0 work months in a split year 0.
 *
 * Household (`tests/pure/fixtures/two-person-household.ts`): Ann 78 (born
 * 1948), Bo 65 (born 1961), MFJ; flat 0% returns, no inflation and no Social
 * Security. Ann's Traditional IRA of 1,000,000 owes the year's whole RMD:
 * 1,000,000 ÷ 24.1 = 41,493.78 (Pub 590-B Table II, Ann 78, Bo 65, 13 years
 * younger). An IRA has no still-working exception (Treas. Reg.
 * § 1.401(a)(9)-2(b)). Brackets 10% to a top, then 30%, no deduction, so a
 * year's tax reads by hand.
 */
import { describe } from "vitest";
import { xfail } from "../../fixtures/answer-key";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  EngineYearProjection,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";

const Y0W = `v0.11.2 Y0W "Every year 0 counts the wages earned before the as-of day" (owner Q-Y0-KNOWN-WAGES)`;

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

describe("answer key: a working year 0's draw is taxed on the whole year's wages (Y0W 1)", () => {
  // As of March 7, year 0 has 10 months left (March–December). Ann works on
  // to 2035 at 120,000 a year with no saving; spending is inside pay, so the
  // year draws only Ann's RMD, 41,493.78. Brackets 10% to 150,000.
  // The year's wages are January–December, 120,000 (the record already reads
  // them). The RMD's tax stacks on them: (120,000 → 150,000) 10% × 30,000 =
  // 3,000, then 30% × (161,493.78 − 150,000) = 3,448.13: 6,448.13. Its money
  // past the need (0) and that tax is reinvested: 41,493.78 − 6,448.13 =
  // 35,045.65. Today the tax stacks on the plan months' 100,000 only
  // (120,000 × 10/12): 10% × 41,493.78 = 4,149.38, leaving 37,344.40.
  xfail({
    id: "engine/Y0W-working-rmd [ENG-05]",
    todo: Y0W,
    run: () => {
      const y = row(
        calculateProjection(
          household(
            IRA(),
            {
              retirementYear: 2035,
              currentSalary: 120_000,
              decumulationAnnualExpenses: 40_000,
            },
            bands(150_000),
          ),
        ).projectionByYear,
        2026,
      );
      if (y.phase !== "accumulation") throw new Error("2026 isn't working");
      return {
        rmd: y.rmd?.amount ?? Number.NaN,
        excess: y.rmd?.excessAmount ?? Number.NaN,
      };
    },
    expected: { rmd: 41_493.78, excess: 35_045.65 },
    today: { rmd: 41_493.78, excess: 37_344.4 },
  });
});

describe("answer key: an earner with no work months in a split year 0 (Y0W 3)", () => {
  // As of March 20 (after mid-month, so March is gone), year 0 has 9 months
  // left, April–December; January–March are before the plan. The household
  // retires in 2026. Ann (120,000 a year) is paid through March 31, so she has
  // 0 of the plan's months; Bo (60,000) works April–June, 3. The retired
  // months, July–December, spend 40,000 × 6/12 = 20,000, which the RMD
  // covers, so the draw is the RMD, 41,493.78. Brackets 10% to 60,000.
  // The year's wages: Bo's January–June, 60,000 × 6/12 = 30,000, and Ann's
  // January–March, 120,000 × 3/12 = 30,000: 60,000. The draw's tax stacks on
  // them: 30% × 41,493.78 = 12,448.13. Today Ann's months drop and the draw
  // stacks on Bo's 30,000: 10% × 30,000 + 30% × 11,493.78 = 6,448.13
  // (6,448.134; the engine rounds each tax to the cent before the difference,
  // so it reads 6,448.14: within the case's cent).
  xfail({
    id: "engine/Y0W-zero-months [ENG-05]",
    todo: Y0W,
    run: () => {
      const y = row(
        calculateProjection(
          household(
            IRA(),
            {
              retirementYear: 2026,
              currentSalary: 180_000,
              salaryByPerson: { 1: 120_000, 2: 60_000 },
              decumulationAnnualExpenses: 40_000,
              asOfDate: new Date(2026, 2, 20),
              retirementYearWorkMonths: { 1: 0, 2: 3 },
            },
            bands(60_000),
          ),
        ).projectionByYear,
        2026,
      );
      if (y.phase !== "decumulation") throw new Error("2026 isn't retired");
      return {
        draw: y.totalTraditionalWithdrawal,
        pay: y.workPay?.total ?? 0,
        tax: y.taxCost,
      };
    },
    expected: { draw: 41_493.78, pay: 15_000, tax: 12_448.13 },
    today: { draw: 41_493.78, pay: 15_000, tax: 6_448.13 },
    tolerance: 0.01,
  });
});
