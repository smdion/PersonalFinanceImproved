/**
 * followedOtherWages: each earner's followed job's federally taxable other
 * pay over a year of its checks. Self-derived.
 */
import { describe, expect, it } from "vitest";
import { followedOtherWages } from "@/lib/pure/household/followed-other-pay";
import type { EndedJobComp } from "@/lib/pure/household/work-months";
import type { EarningLine } from "@/lib/pure/paycheck/paycheck.types";

const line = (amount: number, federalTaxable: boolean): EarningLine => ({
  name: federalTaxable ? "Shift pay" : "Per diem",
  amount,
  isCash: true,
  federalTaxable,
  ficaTaxable: federalTaxable,
});

const comp = (
  salary: number,
  earnings: EarningLine[],
  payPeriod: EndedJobComp["calendar"]["payPeriod"],
): EndedJobComp => ({
  salary,
  bonusGross: 0,
  earnings,
  calendar: {
    payPeriod,
    anchorPayDate: null,
    bonusMonth: null,
    bonusDayOfMonth: null,
  },
});

describe("followedOtherWages", () => {
  it("each earner's taxable other pay over a year of checks", () => {
    const comps: Record<number, EndedJobComp> = {
      // 200 taxable a biweekly check: 26 × 200 = 5,200; the 100 untaxed is left out.
      10: comp(100_000, [line(200, true), line(100, false)], "biweekly"),
      // 50 taxable a monthly check: 12 × 50 = 600.
      20: comp(60_000, [line(50, true)], "monthly"),
    };
    const jobs = [
      { id: 10, personId: 1 },
      { id: 20, personId: 2 },
    ];
    expect(followedOtherWages(jobs, (id) => comps[id])).toEqual({
      byPerson: { 1: 5_200, 2: 600 },
      unsalaried: [],
    });
  });

  it("a job with other pay and no salary counts none and is named; one with no entry adds none", () => {
    const comps: Record<number, EndedJobComp> = {
      10: comp(0, [line(200, true)], "biweekly"),
    };
    const jobs = [
      { id: 10, personId: 1 },
      { id: 20, personId: 2 },
    ];
    expect(followedOtherWages(jobs, (id) => comps[id])).toEqual({
      byPerson: undefined,
      unsalaried: [{ id: 10, personId: 1 }],
    });
  });
});
