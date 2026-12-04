/**
 * RMD smoothing projects the year's draw as every later year's, so it reads
 * a retired year 0's draw as a year's rate (UD-01): the part year's over its
 * share. Household: `two-person-household.ts` (Ann 78, Bo 65, MFJ; flat 20%
 * on taxable income, 0% returns, no inflation), retired, need 40,000.
 */
import { describe, expect, it, vi } from "vitest";

// Each call's year (Ann's age there) and the draw it projects forward.
const calls = vi.hoisted(() => [] as { annAge: number; need: number }[]);
vi.mock("@/lib/pure/engine/rmd-smoothing", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/pure/engine/rmd-smoothing")>();
  return {
    ...actual,
    computeRmdSmoothingTargets: (
      input: Parameters<typeof actual.computeRmdSmoothingTargets>[0],
    ) => {
      calls.push({
        annAge: input.people.find((p) => p.personId === 1)?.currentAge ?? -1,
        need: input.currentProjectedAnnualSpendingNeed,
      });
      return actual.computeRmdSmoothingTargets(input);
    },
  };
});

import { calculateProjection } from "@/lib/pure/engine";
import { acct, household } from "../fixtures/two-person-household";

const run = (asOfDate: Date) => {
  calls.length = 0;
  calculateProjection(
    household(
      [acct("Traditional IRA", "ira", 1_000_000, 1)],
      { decumulationAnnualExpenses: 40_000, asOfDate },
      { rmdSmoothingEnabled: true },
    ),
  );
  return calls;
};

describe("RMD smoothing in a retired year 0 (UD-01)", () => {
  it("as of March 7 (10/12 of the year) it projects a year's draw, 50,000, not year 0's 41,666.66", () => {
    // Year 0 draws 41,666.66 for 10/12 of the year (answer key D2-retired):
    // 41,666.66 ÷ 10/12 = 49,999.99, a year's 40,000 ÷ 0.8 = 50,000 to the
    // cent's rounding. 2027, a whole year, draws the same 50,000.
    const [y0, y1] = run(new Date(2026, 2, 7));
    expect(y0?.annAge).toBe(78);
    expect(y0?.need).toBeCloseTo(50_000, 1);
    expect(y1?.annAge).toBe(79);
    expect(y1?.need).toBeCloseTo(50_000, 1);
  });

  it("as of Dec 20 (no months left) year 0 projects nothing; 2027 is the first", () => {
    const [first] = run(new Date(2026, 11, 20));
    expect(first?.annAge).toBe(79);
    expect(first?.need).toBeCloseTo(50_000, 1);
  });
});
