/** A projected year's phase: a working year carries no exclusion; a retirement
 *  year carries its Portfolio-parented balances. A retirement year 0 is a
 *  working year only while someone is paid in it. */
import { describe, expect, it } from "vitest";
import { yearPhase } from "@/lib/pure/engine/projection-year-handlers/year-phase";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";
import { household } from "../fixtures/two-person-household";

const indKey = makeIndKey();
const retirementIra = makeIndividualAccount({
  name: "Retirement IRA",
  category: "ira",
  parentCategory: "Retirement",
});
const portfolioIra = makeIndividualAccount({
  name: "Portfolio IRA",
  category: "ira",
  parentCategory: "Portfolio",
});
const indAccounts = [retirementIra, portfolioIra];
const indBalance = new Map([
  [indKey(retirementIra), 100_000],
  [indKey(portfolioIra), 40_000],
]);

/** The fixture household (as of 2026-03-07) retiring in 2026, year 0. */
const ctx = (
  firstYearFraction: number,
  pay: Partial<ProjectionInput> = { currentSalary: 100_000 },
  more: {
    salaryOverrideMap?: Map<number, number>;
    perPersonSalaryOverrides?: Map<number, Map<number, number>>;
    workingYearsByPerson?: Record<
      number,
      { start: number | null; end: number | null }
    >;
  } = {},
) => ({
  input: household([], { retirementYear: 2026, ...pay }),
  firstYearFraction,
  hasPerPersonSalary: pay.salaryByPerson !== undefined,
  salaryGrowthRate: 0,
  currentYearBonusAdjustment: new Map<number, number>(),
  salaryOverrideMap: more.salaryOverrideMap ?? new Map<number, number>(),
  perPersonSalaryOverrides:
    more.perPersonSalaryOverrides ?? new Map<number, Map<number, number>>(),
  workingYearsByPerson: more.workingYearsByPerson ?? {},
  indAccounts,
  indKey,
});
const working = (c: ReturnType<typeof ctx>) =>
  yearPhase(2026, 0, c, indBalance).isAccumulation;

describe("yearPhase", () => {
  it("a year before retirement is a working year, with no exclusion", () => {
    expect(yearPhase(2025, 0, ctx(1), indBalance)).toEqual({
      isAccumulation: true,
      nonRetirement: undefined,
    });
  });

  it("retiring partway through year 0 with someone paid runs year 0 as a working year", () => {
    expect(working(ctx(0.5))).toBe(true);
  });

  it("retiring in year 0 with nobody paid runs year 0 as a retirement year", () => {
    expect(working(ctx(0.5, { currentSalary: 0 }))).toBe(false);
    // A year-0 override of $0 leaves nobody paid; one above $0 pays.
    const overrides = (value: number) => ({
      salaryOverrideMap: new Map([[2026, value]]),
    });
    expect(working(ctx(0.5, undefined, overrides(0)))).toBe(false);
    expect(working(ctx(0.5, { currentSalary: 0 }, overrides(50_000)))).toBe(
      true,
    );
  });

  it("an earner whose working years ended before year 0 isn't paid in it", () => {
    const ended = { workingYearsByPerson: { 1: { start: null, end: 2025 } } };
    expect(working(ctx(0.5, undefined, ended))).toBe(false);
    // Per person: one earner at work is enough; nobody at work isn't.
    const perPerson = { salaryByPerson: { 1: 100_000, 2: 50_000 } };
    expect(working(ctx(0.5, perPerson, ended))).toBe(true);
    expect(
      working(
        ctx(0.5, perPerson, {
          workingYearsByPerson: {
            1: { start: null, end: 2025 },
            2: { start: null, end: 2025 },
          },
        }),
      ),
    ).toBe(false);
  });

  // As of January 1–15 year 0 has all 12 months left: retiring in it is
  // retiring at its start, pay or not (a gap ENG-04 names).
  it("a retirement year 0 with all its months left is retired, even with pay", () => {
    expect(working(ctx(1))).toBe(false);
  });

  it("a retirement year carries only its Portfolio-parented balances", () => {
    const phase = yearPhase(2026, 0, ctx(1, { currentSalary: 0 }), indBalance);
    expect(phase.isAccumulation).toBe(false);
    expect(phase.nonRetirement?.trad.ira).toBe(40_000);
    expect(phase.nonRetirement?.grandTotal).toBe(40_000);
  });

  it("a retirement year with no Portfolio money carries a zero exclusion, not none", () => {
    const phase = yearPhase(
      2027,
      1,
      ctx(1),
      new Map([[indKey(retirementIra), 100_000]]),
    );
    expect(phase.nonRetirement?.grandTotal).toBe(0);
  });
});
