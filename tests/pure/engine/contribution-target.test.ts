/** The year's contribution target sums each row's yearly money as configured, before the caps. */
import { describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  ContributionSpec,
  EngineYearProjection,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const brokerage = withAccountId(
  acct("Ann Brokerage", "brokerage", 0, 1, "afterTax"),
);

/** Ann's brokerage row: 6,000 a year, which scales with pay (the account type's rule). */
const brokerageRow: ContributionSpec = {
  category: "brokerage",
  name: "Ann Brokerage",
  method: "fixed_annual",
  value: 6_000,
  salaryFraction: 0,
  baseAnnual: 6_000,
  taxTreatment: "after_tax",
  personId: 1,
  allocationPriority: 0,
  parentCategory: "Portfolio",
  contributionAccountId: 9,
  account: paysInto(brokerage),
};

const target = (ys: EngineYearProjection[], year: number) => {
  const y = ys.find((r) => r.year === year);
  if (y?.phase !== "accumulation") throw new Error(`${year} isn't working`);
  return y.targetContribution;
};

describe("yearContributionTarget", () => {
  // Pay 100,000 grows 10% a year: 2027's pay is 110,000, so the row that follows
  // pay puts in 6,000 × 1.1 = 6,600, and the target sums that.
  it("sums a dollar row that follows pay at its grown money: 6,600", () => {
    const ys = calculateProjection(
      household([brokerage], {
        retirementYear: 2035,
        currentSalary: 100_000,
        salaryGrowthRate: 0.1,
        projectionEndYear: 2028,
        contributionSpecs: [brokerageRow],
      }),
    ).projectionByYear;
    expect(target(ys, 2027)).toBeCloseTo(6_600, 2);
  });

  // A row set to 10,000 over its 8,000 IRA limit (7,000 + Ann's 1,000 catch-up) is
  // carried at 8,000; the target is before the caps, so it sums the 10,000 set.
  it("sums an over-limit row at its money as set: 10,000, not the capped 8,000", () => {
    const ira = withAccountId(acct("Ann IRA", "ira", 0, 1));
    const over: ContributionSpec = {
      ...brokerageRow,
      category: "ira",
      name: "Ann IRA",
      value: 8_000,
      baseAnnual: 8_000,
      taxTreatment: "pre_tax",
      parentCategory: "Retirement",
      contributionScaling: "fixed_dollars",
      configured: { value: 10_000, baseAnnual: 10_000 },
      account: paysInto(ira),
    };
    const ys = calculateProjection(
      household([ira], {
        retirementYear: 2035,
        currentSalary: 100_000,
        projectionEndYear: 2028,
        contributionSpecs: [over],
      }),
    ).projectionByYear;
    expect(target(ys, 2027)).toBeCloseTo(10_000, 2);
  });
});
