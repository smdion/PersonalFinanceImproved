/**
 * A split retirement year in the Brokerage view: the work months' saving
 * the engine records on the Portfolio brokerage, and the reported ramp beside
 * it, worked by hand.
 */
import { describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import { calculateBrokerageGoals } from "@/lib/pure/savings/brokerage-goals";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const AS_OF = new Date(2026, 2, 7);

/** Bo's Portfolio brokerage row of 12,000 a year, ending at retirement, and
 *  the year `year` of the Brokerage view of a household retiring in
 *  `retirementYear` with `workMonths` of Bo's in it. */
function brokerageYear(
  retirementYear: number,
  workMonths: number,
  year: number,
) {
  const boBrokerage = withAccountId({
    ...acct("Bo brokerage", "brokerage", 0, 2, "afterTax"),
    parentCategory: "Portfolio",
  });
  const spec: ContributionSpec = {
    category: "brokerage",
    name: "Bo brokerage",
    method: "fixed_annual",
    value: 12_000,
    salaryFraction: 0,
    baseAnnual: 12_000,
    taxTreatment: "after_tax",
    personId: 2,
    allocationPriority: 0,
    contributionScaling: "fixed_amount",
    parentCategory: "Portfolio",
    contributionAccountId: 8,
    account: paysInto(boBrokerage),
  };
  const engineYears = calculateProjection(
    household([acct("Bo IRA", "ira", 1_000_000, 2), boBrokerage], {
      asOfDate: AS_OF,
      currentSalary: 120_000,
      retirementYear,
      decumulationAnnualExpenses: 40_000,
      retirementYearWorkMonths: { 2: workMonths },
      contributionSpecs: [spec],
      brokerageContributionRamp: 1_000,
    }),
  ).projectionByYear;
  const view = calculateBrokerageGoals({
    asOfDate: AS_OF,
    goals: [],
    engineYears,
  });
  const row = view.projectionByYear.find((y) => y.year === year);
  if (!row) throw new Error(`no ${year} row`);
  return { contribution: row.contribution, ramp: row.ramp };
}

describe("calculateBrokerageGoals: a split retirement year", () => {
  // Year 0 retires with 4 work months: they put in 12,000 × 4/12 = 4,000.
  // Year 0 reports no ramp.
  it("year 0's work months put 4,000 into the brokerage", () => {
    expect(brokerageYear(2026, 4, 2026)).toEqual({
      contribution: 4_000,
      ramp: 0,
    });
  });

  // Retiring in 2027 with 6 work months: they put in 12,000 × 6/12 = 6,000,
  // and the year reports its ramp, 1,000 × 1: 7,000 in all.
  it("a later split year's 6 work months put in 6,000, beside its 1,000 ramp", () => {
    expect(brokerageYear(2027, 6, 2027)).toEqual({
      contribution: 7_000,
      ramp: 1_000,
    });
  });

  // 2028, retired all year: the row has ended, and the year reports its ramp,
  // 1,000 × 2 = 2,000, as the ramp, not as the row's own money.
  it("the retirement year after reports its 2,000 ramp as the ramp", () => {
    expect(brokerageYear(2027, 6, 2028)).toEqual({
      contribution: 2_000,
      ramp: 2_000,
    });
  });
});
