/**
 * The spending-stability reading the Simulation and the stability chart share: the retirement
 * years that spend, each figure a rate a year (UD-01). The household is retired since 2013, need
 * 40,000, a 1,000,000 Traditional IRA, as of Mar 7 2026 (10/12 of the year left).
 */
import { describe, expect, it } from "vitest";
import { calculateProjection, yearlyRate } from "@/lib/pure/engine";
import { stabilityReading } from "@/lib/pure/simulation/stability-reading";
import { strategySpending } from "@/lib/pure/retirement/strategy-spending";
import { acct, household } from "../fixtures/two-person-household";

const share = 10 / 12;
const run = (asOfDate?: Date) =>
  calculateProjection(
    household([acct("Traditional IRA", "ira", 1_000_000, 1)], {
      decumulationAnnualExpenses: 40_000,
      ...(asOfDate ? { asOfDate } : {}),
    }),
  );

describe("stabilityReading", () => {
  it("year 0's spending and budget are its part year's over its share", () => {
    const [first] = stabilityReading(run().projectionByYear);
    expect(first!.row.year).toBe(2026);
    expect(first!.spending).toBeCloseTo(
      strategySpending(first!.row) / share,
      6,
    );
    expect(first!.budget).toBeCloseTo(first!.row.budgetOnlyExpenses / share, 6);
    expect(first!.raiseBaseline).toBeCloseTo(
      first!.row.targetWithdrawal / share,
      6,
    );
  });

  it("a whole year reads as it is", () => {
    const [, second] = stabilityReading(run().projectionByYear);
    expect(second!.draw).toBe(second!.row.totalWithdrawal);
    expect(second!.budget).toBe(second!.row.budgetOnlyExpenses);
  });

  it("a raise baseline is the year's need, not the balance left when the money runs out", () => {
    const short = calculateProjection(
      household([acct("Traditional IRA", "ira", 100_000, 1)], {
        decumulationAnnualExpenses: 40_000,
      }),
    );
    const readings = stabilityReading(short.projectionByYear);
    const runsOut = readings.find((r) => r.row.unmetNeedMaterial === true);
    expect(runsOut).toBeDefined();
    expect(runsOut!.raiseBaseline).toBeGreaterThan(runsOut!.draw * 1.1);
    // A year whose need is met keeps its target to the cent.
    const met = readings.filter((r) => r.row.unmetNeed === undefined);
    expect(met.length).toBeGreaterThan(0);
    for (const r of met)
      expect(r.raiseBaseline).toBe(
        yearlyRate(r.row.targetWithdrawal, r.row.proRateFraction),
      );
  });

  it("a December year 0 has no share and isn't read: the first reading is 2027", () => {
    const [first] = stabilityReading(
      run(new Date(2026, 11, 20)).projectionByYear,
    );
    expect(first!.row.year).toBe(2027);
  });
});
