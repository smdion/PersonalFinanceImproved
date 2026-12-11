import { describe, it, expect } from "vitest";
import {
  buildSavingsPool,
  computeMaxMonthlyFunding,
  fillSavingsPool,
  fundingAfterEdit,
  lockInPercents,
  type CapacityPerson,
  type GoalFunding,
} from "@/lib/pure/savings/savings-capacity";

describe("computeMaxMonthlyFunding", () => {
  it("returns null when no active people", () => {
    const people: CapacityPerson[] = [{ paycheck: null, job: null }];
    expect(computeMaxMonthlyFunding(people, 5000)).toBeNull();
  });

  it("computes funding for a single person with biweekly pay", () => {
    const people: CapacityPerson[] = [
      {
        paycheck: { netPay: 3000, periodsPerYear: 26 },
        job: { id: 1 },
      },
    ];
    // Monthly net: 3000 * 26/12 = 6500
    // Max funding: 6500 - 5000 = 1500
    expect(computeMaxMonthlyFunding(people, 5000)).toBeCloseTo(1500, 0);
  });

  it("computes funding for multiple people", () => {
    const people: CapacityPerson[] = [
      {
        paycheck: { netPay: 3000, periodsPerYear: 26 },
        job: { id: 1 },
      },
      {
        paycheck: { netPay: 2000, periodsPerYear: 24 },
        job: { id: 2 },
      },
    ];
    // Person 1 monthly: 3000 * 26/12 = 6500
    // Person 2 monthly: 2000 * 24/12 = 4000
    // Total net: 10500
    // Max funding: 10500 - 8000 = 2500
    expect(computeMaxMonthlyFunding(people, 8000)).toBeCloseTo(2500, 0);
  });

  it("uses budgetPerMonth override when provided", () => {
    const people: CapacityPerson[] = [
      {
        paycheck: { netPay: 3000, periodsPerYear: 26 },
        job: { id: 1 },
        budgetPerMonth: 2.5, // override periods per month
      },
    ];
    // Monthly net: 3000 * 2.5 = 7500
    // Max funding: 7500 - 5000 = 2500
    expect(computeMaxMonthlyFunding(people, 5000)).toBeCloseTo(2500, 0);
  });

  it("skips inactive people (no paycheck)", () => {
    const people: CapacityPerson[] = [
      {
        paycheck: { netPay: 3000, periodsPerYear: 26 },
        job: { id: 1 },
      },
      { paycheck: null, job: null },
    ];
    // Only person 1 counts: 3000 * 26/12 = 6500
    expect(computeMaxMonthlyFunding(people, 5000)).toBeCloseTo(1500, 0);
  });

  it("returns negative when budget exceeds income", () => {
    const people: CapacityPerson[] = [
      {
        paycheck: { netPay: 2000, periodsPerYear: 24 },
        job: { id: 1 },
      },
    ];
    // Monthly net: 2000 * 24/12 = 4000
    // Max funding: 4000 - 5000 = -1000
    expect(computeMaxMonthlyFunding(people, 5000)).toBeCloseTo(-1000, 0);
  });
});

const dollars = (monthlyContribution: number): GoalFunding => ({
  allocationPercent: null,
  monthlyContribution,
});
const percent = (p: number, stored = 0): GoalFunding => ({
  allocationPercent: p,
  monthlyContribution: stored,
});

describe("fillSavingsPool", () => {
  it("gives a percent goal its share of the whole surplus when no goal is in dollars", () => {
    // 37% of 2,229.98 = 825.0926, to the cent 825.09.
    const fill = fillSavingsPool([percent(37, 800)], 2229.98);
    expect(fill.amounts).toEqual([825.09]);
    expect(fill.percentBase).toBe(2229.98);
    expect(fill.shares).toEqual([37]);
  });

  it("fills dollar goals first and percent goals from what is left", () => {
    // 1,000 − 300 = 700; 40% of 700 = 280. A dollar goal has no share.
    const fill = fillSavingsPool([percent(40), dollars(300)], 1_000);
    expect(fill.amounts).toEqual([280, 300]);
    expect(fill.percentBase).toBe(700);
    expect(fill.shares).toEqual([40, null]);
    expect(fill.percentsOver100).toBe(false);
    expect(fill.dollarsOverSurplus).toBe(false);
  });

  it("scales percents that total over 100 down to the base, and flags it", () => {
    // 60% + 60% = 120%: each takes 60 × 100/120 = 50% of 1,000.
    const fill = fillSavingsPool([percent(60), percent(60)], 1_000);
    expect(fill.amounts).toEqual([500, 500]);
    expect(fill.shares[0]).toBeCloseTo(50, 10);
    expect(fill.percentsOver100).toBe(true);
  });

  it("leaves percent goals at $0 when dollar goals take more than the surplus, and flags it", () => {
    const fill = fillSavingsPool([dollars(1_200), percent(50, 400)], 1_000);
    expect(fill.amounts).toEqual([1_200, 0]);
    expect(fill.percentBase).toBe(0);
    expect(fill.dollarsOverSurplus).toBe(true);
  });

  it("keeps a percent goal's stored amount with no surplus to fill from", () => {
    const fill = fillSavingsPool([percent(37, 825), dollars(100)], null);
    expect(fill.amounts).toEqual([825, 100]);
    expect(fill.percentBase).toBeNull();
    expect(fill.dollarsOverSurplus).toBe(false);
  });

  it("flags neither case for percents that total 100 at 3 places, or a short surplus with no dollar goal", () => {
    const thirds = fillSavingsPool(
      [percent(33.333), percent(33.333), percent(33.334)],
      -50,
    );
    expect(thirds.percentsOver100).toBe(false);
    expect(thirds.dollarsOverSurplus).toBe(false);
  });

  it("gives a 0% goal $0 whatever the surplus", () => {
    expect(fillSavingsPool([percent(0, 825)], 5_000).amounts).toEqual([0]);
  });
});

describe("lockInPercents", () => {
  it("rounds each percent to 3 places", () => {
    // 100 of 300 = 33.333%.
    expect(lockInPercents([percent(1, 100)], 300, [0])).toEqual({
      percents: [33.333],
    });
  });

  it("is each target's dollars as a percent of the pool left after the dollar goals", () => {
    // Base 1,000 − 300 = 700: 280 → 40%, 70 → 10%.
    const goals = [percent(1, 280), dollars(300), percent(1, 70)];
    expect(lockInPercents(goals, 1_000, [0, 2])).toEqual({
      percents: [40, 10],
    });
  });

  it("refuses with no pool left after the dollar goals", () => {
    expect(lockInPercents([percent(10, 50), dollars(900)], 900, [0])).toEqual({
      reason: "noBase",
    });
  });

  it("refuses a goal that takes more than the base, naming its index", () => {
    expect(
      lockInPercents([dollars(300), percent(10, 800)], 1_000, [1]),
    ).toEqual({
      reason: "overBase",
      index: 1,
    });
  });

  it("refuses percents that would total over 100 with the goals left as they are", () => {
    // 600 of 1,000 = 60%, beside a stored 50%: 110%.
    expect(
      lockInPercents([percent(10, 600), percent(50, 500)], 1_000, [0]),
    ).toEqual({ reason: "over100" });
  });
});

describe("fundingAfterEdit", () => {
  const goals = [percent(40, 280), dollars(300)];

  it("keeps a percent goal a percent goal when its dollars are typed", () => {
    // 350 of the 700 left after the dollar goal = 50%.
    expect(fundingAfterEdit(goals, 1_000, 0, { dollars: 350 })).toEqual({
      allocationPercent: 50,
      monthlyContribution: 350,
    });
  });

  it("stores at most 100%, at its fill, when a percent goal's dollars pass the base", () => {
    expect(fundingAfterEdit(goals, 1_000, 0, { dollars: 900 })).toEqual({
      allocationPercent: 100,
      monthlyContribution: 700,
    });
  });

  it("stores a percent goal's typed dollars at the fill of the percent kept", () => {
    // 100 of 300 = 33.333%; its fill is 33.333% × 300 = 99.999 → 100.00.
    const two = [percent(10), dollars(700)];
    expect(fundingAfterEdit(two, 1_000, 0, { dollars: 100 })).toEqual({
      allocationPercent: 33.333,
      monthlyContribution: 100,
    });
  });

  it("keeps a dollar goal a dollar goal when its dollars are typed", () => {
    expect(fundingAfterEdit(goals, 1_000, 1, { dollars: 250 })).toEqual(
      dollars(250),
    );
  });

  it("makes a goal a percent goal when its percent is typed, at its fill amount", () => {
    // The 300 goal turns into 25%: the base is the whole 1,000; 25% = 250.
    expect(fundingAfterEdit(goals, 1_000, 1, { percent: 25 })).toEqual({
      allocationPercent: 25,
      monthlyContribution: 250,
    });
  });

  it("keeps a percent goal's percent with no surplus to divide by", () => {
    expect(fundingAfterEdit(goals, null, 0, { dollars: 350 })).toEqual({
      allocationPercent: 40,
      monthlyContribution: 350,
    });
  });
});

describe("buildSavingsPool", () => {
  it("fills the active goals only, read from their stored text", () => {
    const row = (id: number, isActive: boolean, percent: string | null) => ({
      id,
      isActive,
      allocationPercent: percent,
      monthlyContribution: percent === null ? `${id}00.00` : "1",
    });
    // Goal 8 is $800 on its own; goal 9 is inactive and left out.
    const pool = buildSavingsPool(
      [row(7, true, "40.000"), row(8, true, null), row(9, false, null)],
      1_000,
    );
    expect(pool.ids).toEqual([7, 8]);
    // 40% of 1,000 − 800 = 80.
    expect(pool.fill.amounts).toEqual([80, 800]);
    expect(pool.surplus).toBe(1_000);
  });
});
