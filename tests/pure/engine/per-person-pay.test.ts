/**
 * Two people, two raises: what follows pay follows each person's own pay,
 * not the household's. The match on Bo's spec stays flat while Ann's raises
 * lift the household, and so does Bo's fixed brokerage saving.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  ContributionSpec,
  EngineAccumulationYear,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import {
  BO_401K,
  boBrokerageSaving,
  twoEarners,
} from "../fixtures/two-earners";

const accumulation = (input: ProjectionInput) =>
  calculateProjection(input).projectionByYear.filter(
    (y): y is EngineAccumulationYear => y.phase === "accumulation",
  );
const matchOn = (y: EngineAccumulationYear) =>
  y.slots.find((s) => s.category === "401k")?.employerMatch ?? 0;

describe("pay that moves apart", () => {
  it("the match follows its own person's pay, not the household's", () => {
    const years = accumulation(twoEarners());
    expect(matchOn(years[1]!)).toBeCloseTo(6000, 0);
    expect(matchOn(years[19]!)).toBeCloseTo(6000, 0);
  });

  it("a person's raise moves the match on their own spec", () => {
    const years = accumulation(
      twoEarners({ salaryGrowthRateByPerson: { 1: 0, 2: 0.1 } }),
    );
    expect(matchOn(years[2]!)).toBeCloseTo(6000 * 1.1 ** 2, 0);
  });

  it("a fixed saving that scales with pay follows its own person", () => {
    const input = twoEarners({}, boBrokerageSaving);
    const y = accumulation(input)[10]!;
    const slot = y.slots.find((s) => s.category === "brokerage");
    expect(slot?.employeeContrib).toBeCloseTo(1200, 0);
  });

  describe("a change to a 0% rate", () => {
    const paused = (spec: Partial<ContributionSpec> = {}) => {
      const year = 2029;
      const specs: Partial<ContributionSpec>[] = [
        {
          category: "401k",
          name: "Bo",
          method: "percent_of_salary",
          value: 0.05,
          salaryFraction: 0.4,
          baseAnnual: 3000,
          personId: 2,
          employerShare: 1,
          personPayShare: 1,
          contributionAccountId: 1,
          account: BO_401K,
          ...spec,
        },
      ];
      const base = twoEarners({}, specs);
      const years = accumulation({
        ...base,
        accumulationDefaults: {
          ...base.accumulationDefaults,
          contributionRate: 0.05,
        },
        accumulationOverrides: [{ year, contributionRate: 0 }],
      });
      return {
        before: years.find((r) => r.year === year - 1)!,
        during: years.find((r) => r.year === year)!,
        after: years.find((r) => r.year === year + 2)!,
      };
    };
    const contrib = (r: EngineAccumulationYear) =>
      r.slots.reduce((s, x) => s + x.employeeContrib, 0);

    it("stops contributions and the match that depends on them, until changed", () => {
      const { before, during, after } = paused();
      expect(contrib(before)).toBeGreaterThan(0);
      expect(contrib(during)).toBe(0);
      expect(matchOn(during)).toBe(0);
      expect(contrib(after)).toBe(0);
    });

    it("flat employer money keeps coming", () => {
      const { during, before } = paused({ matchNeedsContribution: false });
      expect(contrib(during)).toBe(0);
      expect(matchOn(during)).toBeGreaterThan(matchOn(before) * 0.9);
    });

    it("match on Portfolio savings keeps coming", () => {
      const { during } = paused({ parentCategory: "Portfolio" });
      expect(matchOn(during)).toBeGreaterThan(0);
    });
  });

  it("raises that match keep the household figure", () => {
    const years = accumulation(
      twoEarners({ salaryGrowthRateByPerson: { 1: 0.03, 2: 0.03 } }),
    );
    expect(matchOn(years[5]!)).toBeCloseTo(6000 * 1.03 ** 5, 0);
  });
});

describe("whose salary a working year's is", () => {
  /** One earner, Bo: the salary runs for the household, as Bo's. */
  const boAlone = (overrides: Partial<ProjectionInput> = {}) =>
    twoEarners({
      currentSalary: 60000,
      salaryByPerson: undefined,
      salaryGrowthRateByPerson: undefined,
      ...overrides,
    });

  it("a household salary is all its named earner's; others have none", () => {
    const years = accumulation(boAlone({ salaryPersonId: 2 }));
    for (const y of years.slice(0, 3))
      expect(y.projectedSalaryByPerson).toEqual({ 2: y.projectedSalary });
    expect(years[2]!.projectedSalary).toBeGreaterThan(60000);
  });

  it("names no one when the input doesn't, and moves no figure", () => {
    const named = accumulation(boAlone({ salaryPersonId: 2 }));
    const unnamed = accumulation(boAlone());
    expect(unnamed[0]!.projectedSalaryByPerson).toBeUndefined();
    expect(unnamed.map((y) => y.projectedSalary)).toEqual(
      named.map((y) => y.projectedSalary),
    );
    expect(unnamed.map((y) => y.totalEmployee)).toEqual(
      named.map((y) => y.totalEmployee),
    );
  });
});
