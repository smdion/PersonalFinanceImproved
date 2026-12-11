/** A year's salary before anyone away is taken out: the year's override, else a raise after
 *  year 0 (capped). */
import { describe, expect, it } from "vitest";
import {
  projectSalary,
  startingSalary,
} from "@/lib/pure/engine/projection-year-handlers/year-salary";
import { household } from "../fixtures/two-person-household";

const ctx = (
  perPerson: boolean,
  more: {
    salaryOverrideMap?: Map<number, number>;
    perPersonSalaryOverrides?: Map<number, Map<number, number>>;
    salaryCap?: number | null;
    rate?: number;
    rateByPerson?: Record<number, number>;
  } = {},
) => ({
  input: household([], {
    currentSalary: 100_000,
    salaryCap: more.salaryCap ?? null,
    ...(perPerson && { salaryByPerson: { 1: 60_000, 2: 40_000 } }),
    salaryGrowthRateByPerson: more.rateByPerson,
  }),
  salaryGrowthRate: more.rate ?? 0.1,
  salaryOverrideMap: more.salaryOverrideMap ?? new Map<number, number>(),
  perPersonSalaryOverrides:
    more.perPersonSalaryOverrides ?? new Map<number, Map<number, number>>(),
  hasPerPersonSalary: perPerson,
});

describe("projectSalary", () => {
  it("year 0 keeps the starting salary; a later year takes its raise, capped", () => {
    const c = ctx(false, { salaryCap: 105_000 });
    const start = startingSalary(c);
    expect(projectSalary(c, start, 2026, 0).salary).toBe(100_000);
    expect(projectSalary(c, start, 2027, 1).salary).toBe(105_000);
  });

  it("a year's override wins, floored at $0", () => {
    const c = ctx(false, { salaryOverrideMap: new Map([[2026, -5]]) });
    expect(projectSalary(c, startingSalary(c), 2026, 0).salary).toBe(0);
  });

  it("per person, each one's own override or raise; the household's is their sum", () => {
    const c = ctx(true, {
      perPersonSalaryOverrides: new Map([[2027, new Map([[2, 0]])]]),
    });
    const next = projectSalary(c, startingSalary(c), 2027, 1);
    expect(next.byPerson.get(1)).toBeCloseTo(66_000, 6);
    expect(next.byPerson.get(2)).toBe(0);
    expect(next.salary).toBeCloseTo(66_000, 6);
  });

  it("a negative raise lowers pay each year after year 0: 95,000, then 90,250", () => {
    const c = ctx(false, { rate: -0.05 });
    const y1 = projectSalary(c, startingSalary(c), 2027, 1);
    expect(y1.salary).toBeCloseTo(95_000, 6);
    expect(projectSalary(c, y1, 2028, 2).salary).toBeCloseTo(90_250, 6);
  });

  it("per person, a negative raise lowers each one's pay, floored at $0", () => {
    // Person 2's own rate, -150%, isn't clamped at -100%: their pay floors at $0.
    const c = ctx(true, { rate: -0.05, rateByPerson: { 2: -1.5 } });
    const next = projectSalary(c, startingSalary(c), 2027, 1);
    expect(next.byPerson.get(1)).toBeCloseTo(57_000, 6);
    expect(next.byPerson.get(2)).toBe(0);
    expect(next.salary).toBeCloseTo(57_000, 6);
  });
});
