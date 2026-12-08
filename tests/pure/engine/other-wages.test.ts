/**
 * A followed job's other pay in a year's wages (`otherWagesOn`): year 0's
 * amount as a share of the earner's year-0 salary. Self-derived.
 */
import { describe, expect, it } from "vitest";
import {
  otherWagesOn,
  startingSalaryOf,
} from "@/lib/pure/engine/projection-year-handlers/other-wages";
import { calculateProjection } from "@/lib/pure/engine";
import { acct, household } from "../fixtures/two-person-household";

const twoEarners = {
  currentSalary: 150_000,
  salaryByPerson: { 1: 100_000, 2: 50_000 },
  otherWagesByPerson: { 1: 5_200 },
};

describe("otherWagesOn", () => {
  it("grows with the salary: 5,200 on 100,000 is 5,356 on 103,000", () => {
    const { total, withOther } = otherWagesOn(twoEarners, {
      1: 103_000,
      2: 51_500,
    });
    expect(total).toBe(5_356);
    expect(withOther).toEqual({ 1: 108_356, 2: 51_500 });
  });

  it("stops with the pay: none on a salary of 0", () => {
    expect(otherWagesOn(twoEarners, { 1: 0, 2: 50_000 }).total).toBe(0);
  });

  it("one earner's household salary carries it (`salaryPersonId`)", () => {
    const input = {
      currentSalary: 100_000,
      salaryPersonId: 1,
      otherWagesByPerson: { 1: 5_200 },
    };
    expect(otherWagesOn(input, { 1: 50_000 }).total).toBe(2_600);
  });

  it("an empty per-person salary map is the household's salary, as the engine reads it", () => {
    const input = {
      currentSalary: 100_000,
      salaryByPerson: {},
      salaryPersonId: 1,
      otherWagesByPerson: { 1: 5_200 },
    };
    expect(startingSalaryOf(input, 1)).toBe(100_000);
    expect(otherWagesOn(input, { 1: 50_000 }).total).toBe(2_600);
  });

  it("no pay this year: none", () => {
    expect(otherWagesOn(twoEarners, undefined)).toEqual({
      total: 0,
      withOther: undefined,
    });
  });
});

describe("the input's other wages", () => {
  const run = (overrides: Parameters<typeof household>[1]) => () =>
    calculateProjection(
      household([acct("Traditional IRA", "ira", 100_000, 1)], {
        retirementYear: 2035,
        ...overrides,
      }),
    );

  it("name an earner: a person with no salary to grow them with is refused", () => {
    expect(
      run({
        currentSalary: 100_000,
        salaryByPerson: { 1: 100_000 },
        otherWagesByPerson: { 2: 5_200 },
      }),
    ).toThrow(/Other wages name person 2, who has no salary/);
  });

  it("are 0 or more", () => {
    expect(
      run({
        currentSalary: 100_000,
        salaryPersonId: 1,
        otherWagesByPerson: { 1: -1 },
      }),
    ).toThrow(/Other wages must each be 0 or more/);
  });
});
