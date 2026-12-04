/**
 * Answer key, the decided engine behaviors (DECISIONS § November review
 * decisions, D1–D12; the pending-decisions table's D2, D6 and the EN3
 * todo item), written before their fixes as expected failures naming the
 * release and item (`v0.11.1 <ITEM>`). Each figure is worked by hand
 * beside it from the decision's text and the invented household.
 *
 * Household (`tests/pure/fixtures/two-person-household.ts`): Ann 78 (born
 * 1948), Bo 65 (born 1961), MFJ; as of 2026-03-07; flat 0% returns and no
 * inflation, so balances read straight; a flat 20% on taxable income
 * (`traditionalFallbackRate`), so a need N is a draw of N ÷ 0.8.
 *
 * Year 0's share (`context.ts`, ENG-05): as of March 7 (day ≤ 15, March
 * still to come) leaves 10 of 12 months, 10/12 of the year.
 *
 * Elsewhere: D1's case is strategies/N3 in `answer-key-routing.test.ts`;
 * LM3Y's (year 0 by checks left for a job held all year) is in
 * `tests/server/services/contributions/cap-pass.test.ts`; D3's (the month
 * comes from a job's end date, which only the payload reads) is engine/D3
 * in `tests/server/services/projection/engine-payload/answer-key-payload.test.ts`;
 * the engine's side of D3 (the split year, fed its work months) is below.
 *
 * The D4, D12.x and D12.18 cases below read year 1 (2027), clear of year
 * 0's share (D2), unless a case says otherwise.
 */
import { describe, expect, it } from "vitest";
import { cents, xfail } from "../../fixtures/answer-key";
import { calculateProjection, firstSpendingYear } from "@/lib/pure/engine";
import { meetsFirstYearNeed } from "@/lib/pure/retirement/coast-fire";
import type {
  ContributionSpec,
  EngineYearProjection,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";
import { capsFromBaseLimits } from "../../helpers/irs-limit-caps";
import { capEffectiveContribs } from "@/lib/pure/contributions/cap-pass";
import { withLeftThisYear } from "@/lib/pure/contributions/cap-request";

const D12_2 = `v0.11.1 EN2 D12.2 "Contribution limits grow by IRS indexing, rounded down by each limit's rule" (decision D12.2, UD-12)`;
const D12_8 = `v0.11.1 EN2 D12.8 "A goal draw is grossed up for its tax from the same brokerage" (decision D12.8, UD-20)`;
const D12_9 = `v0.11.1 EN2 D12.9 "Indexed tax figures grow year by year with IRS rounding" (decision D12.9, UD-22)`;
const D12_10 = `v0.11.1 EN2 D12.10 "The salary cap is a ceiling in today's dollars" (decision D12.10, UD-23)`;
const D12_16 = `v0.11.1 EN2 D12.16 "The tax multiplier scales income tax, above 1 too" (decision D12.16, UD-29)`;
const D12_18 = `v0.11.1 EN2 D12.18 "A lump sum in retirement covers the year's need first" (decision D12.18, UD-31)`;

const IRA = () => [acct("Traditional IRA", "ira", 1_000_000, 1)];

function years(
  overrides: Parameters<typeof household>[1],
  accounts = IRA(),
  decumulation: Parameters<typeof household>[2] = {},
): EngineYearProjection[] {
  return calculateProjection(household(accounts, overrides, decumulation))
    .projectionByYear;
}

/** The fixture's distribution tax rates with `changes` on top. */
function taxRates(
  changes: Partial<
    ProjectionInput["decumulationDefaults"]["distributionTaxRates"]
  >,
): Partial<ProjectionInput["decumulationDefaults"]> {
  return {
    distributionTaxRates: {
      ...household([]).decumulationDefaults.distributionTaxRates,
      ...changes,
    },
  };
}

/** Two brackets, 10% to `top` then 30%, and no standard deduction, so a
 *  year's tax reads by hand. */
const bands = (top: number, changes: Parameters<typeof taxRates>[0] = {}) =>
  taxRates({
    taxBrackets: [
      { threshold: 0, baseWithholding: 0, rate: 0.1 },
      { threshold: top, baseWithholding: top / 10, rate: 0.3 },
    ],
    standardDeduction: undefined,
    ...changes,
  });

/** Year `year`'s row, which must be a retirement year. */
function retiredRow(ys: EngineYearProjection[], year: number) {
  const y = ys.find((r) => r.year === year);
  if (y?.phase !== "decumulation") throw new Error(`${year} isn't retired`);
  return y;
}

/** Year `year`'s row, which must be a working year. */
function workingRow(ys: EngineYearProjection[], year: number) {
  const y = ys.find((r) => r.year === year);
  if (y?.phase !== "accumulation") throw new Error(`${year} isn't working`);
  return y;
}

/** Ann working until 2035 (the fixture's people, a salary and no saving). */
const WORKING = { retirementYear: 2035, currentSalary: 100_000 };

describe("answer key: year 0 of a retired household (decision D2)", () => {
  // Retired since 2013, need 40,000. D2: year 0 spends the year's
  // remaining share, 40,000 × 10/12 = 33,333.33; at the flat 20% the draw
  // is 33,333.33 ÷ 0.8 = 41,666.6625. The solver accepts a draw whose
  // after-tax proceeds are within a cent of the need (RESIDUAL_TOLERANCE,
  // gross-up-search.ts), so it stops at 41,666.66 (proceeds 33,333.328).
  // That covers the year's RMD (1,000,000 ÷ 24.1 = 41,493.78, Pub 590-B
  // Table II, owner 78 and spouse 65), so no RMD top-up. The RMD itself
  // stays whole (the law sizes it from last Dec 31's balance and never
  // prorates it).
  it("engine/D2-retired [ENG-05] year 0 spends 10/12 of 40,000: 33,333.33, a 41,666.66 draw, the RMD whole at 41,493.78", () => {
    const y0 = years({ decumulationAnnualExpenses: 40_000 })[0]!;
    if (y0.phase !== "decumulation") throw new Error("year 0 isn't retired");
    cents(y0.projectedExpenses, 33_333.33);
    cents(y0.totalWithdrawal, 41_666.66);
    cents(y0.rmdAmount, 41_493.78);
  });

  // As of Dec 20 (past mid-December) year 0 has no months left: it spends
  // nothing, and the sustainable withdrawal, a rate a year, is the first
  // year that draws, 2027's: 40,000 ÷ 0.8 = 50,000 (not 0 ÷ 0).
  it("engine/D2-retired-december [ENG-05] as of Dec 20 year 0 spends nothing; the sustainable withdrawal is 2027's 50,000", () => {
    const result = calculateProjection(
      household(IRA(), {
        decumulationAnnualExpenses: 40_000,
        asOfDate: new Date(2026, 11, 20),
      }),
    );
    const y0 = retiredRow(result.projectionByYear, 2026);
    cents(
      {
        spending: y0.projectedExpenses,
        sustainable: result.sustainableWithdrawal,
      },
      { spending: 0, sustainable: 50_000 },
    );
  });

  // The same household: Coast FIRE's first-year check reads the first year
  // that spends, 2027, whose stated need is 40,000 (no inflation), never
  // year 0's empty 0 against 0. 2027 spends its 40,000: the check passes.
  it("retirement/D2-coast-fire-december [ENG-05] as of Dec 20 the first-year need is 2027's 40,000, met by 2027's spending", () => {
    const result = calculateProjection(
      household(IRA(), {
        decumulationAnnualExpenses: 40_000,
        asOfDate: new Date(2026, 11, 20),
      }),
    );
    cents(
      {
        firstYear: firstSpendingYear(result.projectionByYear)?.year ?? 0,
        need: result.firstDecumulationYearStatedNeed ?? Number.NaN,
        meets: meetsFirstYearNeed(result) ? 1 : 0,
      },
      { firstYear: 2027, need: 40_000, meets: 1 },
    );
  });

  // The same household, Ann claimed at 70 on 12,000 a year (no inflation).
  // D2 with owner Q-D2-SS: year 0 is paid the year's share of it, as it
  // spends its share: 12,000 × 10/12 = 10,000; year 1 the whole 12,000.
  it("engine/D2-retired-ss [ENG-05] year 0 is paid 10/12 of its Social Security: 10,000 of 12,000; year 1 all of it", () => {
    const ys = years({
      decumulationAnnualExpenses: 40_000,
      socialSecurityEntries: [
        {
          personId: 1,
          personName: "Ann",
          birthYear: 1948,
          startAge: 70,
          annualAmount: 12_000,
        },
        {
          personId: 2,
          personName: "Bo",
          birthYear: 1961,
          startAge: 70,
          annualAmount: 0,
        },
      ],
    });
    const [y0, y1] = [retiredRow(ys, 2026), retiredRow(ys, 2027)];
    cents(
      {
        y0: y0.ssIncome,
        y0Ann: y0.ssIncomeByPerson?.[0]?.amount ?? Number.NaN,
        y1: y1.ssIncome,
      },
      { y0: 10_000, y0Ann: 10_000, y1: 12_000 },
    );
  });
});

describe("answer key: year 0 read by later years as a whole tax year (decision D2)", () => {
  // As of October 1, year 0 has 3 of 12 months left (context.ts: Oct 1 is
  // before mid-month, so October counts). Bo's IRA only (66 in 2027, no RMD
  // until 75), so every draw is the need's. Both are on Medicare from 2026.
  // The months before October had draws too: the tax year later years read
  // (IRMAA two years on, 42 USC 1395r(i)(4)(B)(i); the next year's senior
  // deduction) is year 0's draw at its rate a year, draw ÷ 3/12.
  const OCTOBER = new Date(2026, 9, 1);
  const BO_IRA = () => [acct("Bo IRA", "ira", 2_000_000, 2)];
  const noTax = taxRates({
    taxBrackets: [{ threshold: 0, baseWithholding: 0, rate: 0 }],
    standardDeduction: undefined,
  });
  /** A flat 10% with no deduction but the senior one: 6,000 a person 65+,
   *  less 6% of MAGI over 150,000 (MFJ), through 2028. */
  const tenPercent = (changes: Parameters<typeof taxRates>[0] = {}) =>
    taxRates({
      taxBrackets: [{ threshold: 0, baseWithholding: 0, rate: 0.1 }],
      standardDeduction: 0,
      additionalStdDeduction65PerSenior: 0,
      obbbaSeniorDeductionPerPerson: 6_000,
      obbbaSeniorPhaseoutStart: 150_000,
      obbbaSeniorPhaseoutRate: 0.06,
      obbbaSeniorSunsetYear: 2028,
      ...changes,
    });

  // Need 240,000, no tax: year 0 draws 240,000 × 3/12 = 60,000, a rate of
  // 60,000 ÷ 3/12 = 240,000 a year. MFJ's first tier is MAGI over 218,000:
  // 1,148.40 a person (CMS26), 2,296.80 for both. 2026 has no earlier year
  // (a plan that starts retired), so it reads its own whole year, 240,000,
  // and pays its share: 2,296.80 × 3/12 = 574.20. 2027 reads its own
  // 240,000: 2,296.80. 2028 reads 2026 as a whole year: 2,296.80 (not the
  // 60,000 of the months left, which is under every tier).
  it("engine/D2-retired-irmaa-lookback [RET-16] 2028 reads year 0's 60,000 as 240,000 a year: 2,296.80; year 0 pays its share, 574.20", () => {
    const ys = years(
      { decumulationAnnualExpenses: 240_000, asOfDate: OCTOBER },
      BO_IRA(),
      noTax,
    );
    cents(
      {
        draw0: retiredRow(ys, 2026).totalWithdrawal,
        y0: retiredRow(ys, 2026).irmaaCost,
        y1: retiredRow(ys, 2027).irmaaCost,
        y2: retiredRow(ys, 2028).irmaaCost,
      },
      { draw0: 60_000, y0: 574.2, y1: 2_296.8, y2: 2_296.8 },
    );
  });

  // Need 180,000 at a flat 10%. Year 0 needs 45,000 and has no senior
  // deduction (no earlier year's MAGI): its draw is 45,000 ÷ 0.9 = 50,000,
  // a rate of 200,000 a year. 2027's senior deduction phases out on that:
  // each 6,000 less 6% × (200,000 − 150,000) = 3,000, so 6,000 for both
  // (IRC 151(d)(5)(C); 2027 is before the 2029 sunset). 2027's draw D pays
  // 10% × (D − 6,000) and leaves 180,000: D = (180,000 − 600) ÷ 0.9 =
  // 199,333.33, its tax 19,333.33 (the 50,000 of the months left would
  // keep the whole 12,000: tax 18,666.67).
  it("engine/D2-retired-senior-phaseout [TAX-22] 2027's senior deduction phases out on year 0's rate, 200,000: 6,000; 2027's tax 19,333.33", () => {
    const ys = years(
      { decumulationAnnualExpenses: 180_000, asOfDate: OCTOBER },
      BO_IRA(),
      tenPercent(),
    );
    cents(
      {
        draw0: retiredRow(ys, 2026).totalWithdrawal,
        draw1: retiredRow(ys, 2027).totalWithdrawal,
        tax1: retiredRow(ys, 2027).taxCost,
      },
      { draw0: 50_000, draw1: 199_333.33, tax1: 19_333.33 },
      0.02,
    );
  });

  // Need 180,000 at a flat 10% (as above): year 0 draws 50,000, a rate of
  // 200,000. Conversions fill 10% up to 1,000,000, capped under the next
  // IRMAA cliff, 218,000, which 2028's premium reads off 2026. On the whole
  // year's 200,000 the room is 218,000 − 200,000 = 18,000 (the months
  // left's 50,000 would leave 168,000, and 2028 would read 218,000 + …).
  // So 2026 converts 18,000, its tax 1,800 from the brokerage, and 2028
  // reads 200,000 + 18,000 = 218,000: no tier, 0.
  it("engine/D2-retired-conversion-cap [RET-16] year 0's conversion stops at the cliff its whole year meets: 18,000; 2028 pays 0", () => {
    const ys = years(
      {
        decumulationAnnualExpenses: 180_000,
        asOfDate: OCTOBER,
        irmaaAwareRothConversions: true,
      },
      [
        ...BO_IRA(),
        acct("Bo brokerage", "brokerage", 1_000_000, 2, "afterTax"),
      ],
      tenPercent({
        taxBrackets: [
          { threshold: 0, baseWithholding: 0, rate: 0.1 },
          { threshold: 1_000_000, baseWithholding: 100_000, rate: 0.3 },
        ],
        enableRothConversions: true,
        rothConversionTarget: 0.1,
      }),
    );
    cents(
      {
        converted: retiredRow(ys, 2026).rothConversionAmount,
        y2: retiredRow(ys, 2028).irmaaCost,
      },
      { converted: 18_000, y2: 0 },
    );
  });

  // As of December 20 year 0 has no months left (engine/D2-retired-december): it
  // spends nothing and draws only Ann's whole RMD, so it has no year's rate
  // to read. It records no tax year, and 2028's premium reads its own MAGI:
  // 240,000, over 218,000, 2,296.80 (an RMD-only record of 2,000,000 ÷
  // 24.1 = 82,987.55 would read as no tier, 0).
  it("engine/D2-december-no-record [RET-16] a year 0 with no months left records no tax year: 2028 reads its own 240,000, 2,296.80", () => {
    const ys = years(
      { decumulationAnnualExpenses: 240_000, asOfDate: new Date(2026, 11, 20) },
      [acct("Traditional IRA", "ira", 2_000_000, 1)],
      noTax,
    );
    cents({ y2: retiredRow(ys, 2028).irmaaCost }, { y2: 2_296.8 });
  });

  // Both 60 (born 1966), on the ACA, no tax: need 100,000, so year 0 draws
  // 100,000 × 3/12 = 25,000, a rate of 100,000 a year. The ACA credit's
  // cliff reads the coverage year's whole MAGI against 400% of the
  // two-person poverty line, 4 × 21,150 = 84,600 (IRC 36B(c)(1)(A)):
  // 100,000 is over it, so year 0's credit is lost, as 2027's is (the
  // months left's 25,000 would keep it).
  it("engine/D2-retired-aca-whole-year [RET-16] year 0's ACA cliff reads its whole year, 100,000 over 84,600: lost", () => {
    const under65 = [1966, 1966];
    const ys = years(
      {
        decumulationAnnualExpenses: 100_000,
        asOfDate: OCTOBER,
        currentAge: 60,
        birthYear: 1966,
        perPersonBirthYears: under65,
        socialSecurityEntries: under65.map((birthYear, i) => ({
          personId: i + 1,
          personName: i === 0 ? "Ann" : "Bo",
          birthYear,
          startAge: 70,
          annualAmount: 0,
        })),
        enableAcaAwareness: true,
      },
      BO_IRA(),
      noTax,
    );
    expect([
      retiredRow(ys, 2026).acaStatus,
      retiredRow(ys, 2027).acaStatus,
    ]).toEqual(["lost", "lost"]);
  });

  // A gap year 0 as of December 20 has no months left either: it records
  // no tax year, so 2028 (both jobs ended in 2025, retired from 2028) reads
  // its own 240,000: 2,296.80 (a record of the empty year 0 would read 0).
  it("engine/D2-gap-december-no-record [RET-16] a gap year 0 with no months left records no tax year: 2028 reads its own 240,000, 2,296.80", () => {
    const ys = years(
      {
        ...WORKING,
        retirementYear: 2028,
        decumulationAnnualExpenses: 240_000,
        annualExpenses: 240_000,
        asOfDate: new Date(2026, 11, 20),
        workingYearsByPerson: {
          1: { start: null, end: 2025 },
          2: { start: null, end: 2025 },
        },
      },
      BO_IRA(),
      noTax,
    );
    cents({ y2028: retiredRow(ys, 2028).irmaaCost }, { y2028: 2_296.8 });
  });

  // A working year 0 as of December 20 has no months left, but its wages
  // are a whole year's already: 300,000, recorded as they are. 2028, the
  // first retired year, reads that worked 2026: over 274,000, the second
  // MFJ tier, 2,884.80 a person (CMS26), 5,769.60 for both.
  it("engine/D2-working-december-record [RET-16] a working year 0 with no months left records its wages: 2028 reads 300,000, 5,769.60", () => {
    const ys = years(
      {
        ...WORKING,
        currentSalary: 300_000,
        retirementYear: 2028,
        decumulationAnnualExpenses: 40_000,
        asOfDate: new Date(2026, 11, 20),
      },
      BO_IRA(),
      noTax,
    );
    cents({ y2028: retiredRow(ys, 2028).irmaaCost }, { y2028: 5_769.6 });
  });

  // A working year 0 records only the months each earner worked. As of
  // April 1 (January–March before the plan), Ann's job at 300,000 a year
  // started March 1, 2 months in, and she works on to 2028: 2026 is
  // March–December, 300,000 × 10/12 = 250,000. 2028 reads it: over 218,000,
  // the first MFJ tier, 2,296.80 (a whole year's 300,000 would be the
  // second, 5,769.60).
  it("engine/Y0-working-record-job-start [RET-16] a working year 0's record counts from a job started in it: 250,000, 2,296.80", () => {
    const ys = years(
      {
        ...WORKING,
        currentSalary: 300_000,
        salaryPersonId: 1,
        retirementYear: 2028,
        decumulationAnnualExpenses: 0,
        asOfDate: new Date(2026, 3, 1),
        firstYearJobStarts: { 1: 2 },
      },
      BO_IRA(),
      noTax,
    );
    cents({ y2028: retiredRow(ys, 2028).irmaaCost }, { y2028: 2_296.8 });
  });

  // Each earner's months run at their own pay. As of July 1 (January–June
  // before the plan), Ann earns 200,000 all year, and Bo's job at 100,000
  // started June 1, 5 months in: June–December, 100,000 × 7/12 =
  // 58,333.33. 2026 is 258,333.33: the first MFJ tier, 2,296.80 (a whole
  // year's 300,000 is the second, 5,769.60; the household's 300,000 × 7/12
  // = 175,000 is under every tier).
  it("engine/Y0-working-record-two-earners [RET-16] a working year 0's record runs each earner's own months: 258,333.33, 2,296.80", () => {
    const ys = years(
      {
        ...WORKING,
        currentSalary: 300_000,
        salaryByPerson: { 1: 200_000, 2: 100_000 },
        retirementYear: 2028,
        decumulationAnnualExpenses: 0,
        asOfDate: new Date(2026, 6, 1),
        firstYearJobStarts: { 2: 5 },
      },
      BO_IRA(),
      noTax,
    );
    cents({ y2028: retiredRow(ys, 2028).irmaaCost }, { y2028: 2_296.8 });
  });

  // The first retirement year after a working year: Ann works through 2026
  // at 170,000 with no saving, so 2026 records 170,000 of W-2 wages, a
  // whole year's (`fullYearWages`). 2027, the first retired year (Ann 79,
  // Bo 66), phases its senior deduction out on that: each 6,000 less 6% ×
  // (170,000 − 150,000) = 1,200, so 9,600 for both (IRC 151(d)(5)(C)). Its
  // draw D pays 10% × (D − 9,600) and leaves 40,000: D = (40,000 − 960) ÷
  // 0.9 = 43,377.78, its tax 3,377.78 (with no MAGI known there is no
  // deduction: 44,444.44 and 4,444.44).
  it("engine/D2-first-retired-senior [TAX-22] 2027 reads 2026's 170,000 of wages: a 9,600 senior deduction, tax 3,377.78", () => {
    const ys = years(
      {
        ...WORKING,
        currentSalary: 170_000,
        retirementYear: 2027,
        decumulationAnnualExpenses: 40_000,
      },
      BO_IRA(),
      tenPercent(),
    );
    cents(
      {
        draw: retiredRow(ys, 2027).totalWithdrawal,
        tax: retiredRow(ys, 2027).taxCost,
      },
      { draw: 43_377.78, tax: 3_377.78 },
      0.02,
    );
  });

  // A gap year 0: both jobs ended in 2025, the plan retires in 2028. No pay
  // and no tax: 2026's gap draw is 240,000 × 3/12 = 60,000, a rate of
  // 240,000 a year; 2027's is 240,000. 2028, the first retired year, reads
  // 2026 as a whole year: 2,296.80 (as 2029 reads 2027).
  it("engine/D2-gap-irmaa-lookback [RET-16] 2028 reads a gap year 0's 60,000 draw as 240,000 a year: 2,296.80", () => {
    const ys = years(
      {
        ...WORKING,
        retirementYear: 2028,
        decumulationAnnualExpenses: 240_000,
        annualExpenses: 240_000,
        asOfDate: OCTOBER,
        workingYearsByPerson: {
          1: { start: null, end: 2025 },
          2: { start: null, end: 2025 },
        },
      },
      BO_IRA(),
      noTax,
    );
    cents(
      {
        gap0: workingRow(ys, 2026).gapDraw?.withdrawal ?? Number.NaN,
        y2028: retiredRow(ys, 2028).irmaaCost,
        y2029: retiredRow(ys, 2029).irmaaCost,
      },
      { gap0: 60_000, y2028: 2_296.8, y2029: 2_296.8 },
    );
  });
});

describe("answer key: a retirement year split by month (decision D3, J26)", () => {
  // Ann retires in 2027 (year 1) after six work months: her job ends June
  // 30 (J26 (a): the last earner's end date in the retirement year; the
  // payload passes it as `retirementYearWorkMonths`, engine/D3 in
  // answer-key-payload.test.ts). D3: 2027 is a retirement year whose
  // retired months, July–December, are 6/12 of it. The retired share
  // spends 40,000 × 6/12 = 20,000 and is paid Social Security 12,000 ×
  // 6/12 = 6,000 (a working month's claimed benefit isn't counted, as no
  // working year counts it). IRMAA is charged for the retired share, as a
  // retired year 0's is (D2): the same tier, half the whole year's charge.
  // A 10,000,000 IRA and 1,000,000 of pay put MAGI in a surcharge tier.
  const BIG_IRA = () => [acct("Traditional IRA", "ira", 10_000_000, 1)];
  const ssAnn = (annualAmount: number) => [
    {
      personId: 1,
      personName: "Ann",
      birthYear: 1948,
      startAge: 70,
      annualAmount,
    },
    {
      personId: 2,
      personName: "Bo",
      birthYear: 1961,
      startAge: 70,
      annualAmount: 0,
    },
  ];
  const splitYear = (workMonths: number | undefined) =>
    retiredRow(
      years(
        {
          ...WORKING,
          currentSalary: 1_000_000,
          retirementYear: 2027,
          decumulationAnnualExpenses: 40_000,
          socialSecurityEntries: ssAnn(12_000),
          irmaaOnTopOfBudget: true,
          ...(workMonths === undefined
            ? {}
            : { retirementYearWorkMonths: { 1: workMonths } }),
        },
        BIG_IRA(),
      ),
      2027,
    );
  it("engine/D3-retired-share [ENG-05] six work months: the year spends 20,000, is paid 6,000 and pays half the IRMAA", () => {
    const y = splitYear(6);
    const whole = splitYear(undefined);
    if (!(whole.irmaaCost > 0)) throw new Error("no IRMAA to share");
    cents(
      {
        share: y.proRateFraction ?? 1,
        spending: y.projectedExpenses,
        ss: y.ssIncome,
        irmaaShare: y.irmaaCost / whole.irmaaCost,
      },
      { share: 0.5, spending: 20_000, ss: 6_000, irmaaShare: 0.5 },
      0.0001,
    );
  });

  // The whole year is in the plan, work months and retired months alike,
  // so it grows a whole year: 5% (not (1.05)^(6/12) − 1, a retired year 0's
  // share of growth, whose earlier months are before the plan).
  it("engine/D3-growth-whole [ENG-05] the split year grows a whole year's 5%", () => {
    const y = retiredRow(
      years(
        {
          ...WORKING,
          retirementYear: 2027,
          returnRates: [{ label: "5%", rate: 0.05 }],
          retirementYearWorkMonths: { 1: 6 },
        },
        IRA(),
      ),
      2027,
    );
    cents(y.returnRate * 100, 5);
  });

  // The work months are paid: 100,000 × 6/12 = 50,000, gross (no pre-tax
  // savings until the work months save). The pay isn't drawn for spending;
  // it sits in the year's income under the draw. Brackets 10% to 60,000,
  // then 30%, no deduction, so the year's tax reads by hand. Ann's 2026
  // RMD, taken in the working year 0 (decision D5), is 1,000,000 ÷ 24.1 =
  // 41,493.78 (Ann 78, Bo 65, Table II), leaving 958,506.22 at 0%. The
  // draw is the year's whole RMD, 958,506.22 ÷ 23.2 = 41,314.92 (Ann 79,
  // Bo 66), all Traditional. Stacked on the pay its tax is the year's tax
  // less the pay's own: (6,000 + 30% × (91,314.92 − 60,000)) − 5,000 =
  // 15,394.48 − 5,000 = 10,394.48 (alone, 10% × 41,314.92 = 4,131.49).
  it("engine/D3-work-pay-stacked [ENG-05] six work months are paid 50,000, not drawn; the draw's tax stacks on them: 10,394.48", () => {
    const y = retiredRow(
      years(
        {
          ...WORKING,
          retirementYear: 2027,
          decumulationAnnualExpenses: 40_000,
          retirementYearWorkMonths: { 1: 6 },
        },
        IRA(),
        bands(60_000),
      ),
      2027,
    );
    cents(
      {
        pay: y.workPay?.total ?? 0,
        draw: y.totalTraditionalWithdrawal,
        tax: y.taxCost,
      },
      { pay: 50_000, draw: 41_314.92, tax: 10_394.48 },
      // The tax's last cent: the engine reads 10,394.47 from the half cent
      // it rounds (10,394.476).
      0.01,
    );
  });

  // Bo's accounts (66 in 2027: no RMD), so the draw is the need's. The
  // retired share needs 20,000 after tax. The bracket target is 10%, whose
  // band ends at 60,000; routing fills it from the Traditional IRA and
  // takes the rest from the Roth. The 50,000 of wages sit at the bottom of
  // the band, so 60,000 − 50,000 = 10,000 is Traditional, taxed at 10%:
  // 1,000, delivering 9,000; the Roth gives the other 11,000 (a band
  // that left the wages out would take all of it from Traditional,
  // 20,000 ÷ 0.9 = 22,222.22).
  it("engine/D3-work-pay-routing [ENG-05] the wages fill the bracket target's band first: 10,000 Traditional, 11,000 Roth", () => {
    const y = retiredRow(
      years(
        {
          ...WORKING,
          retirementYear: 2027,
          decumulationAnnualExpenses: 40_000,
          retirementYearWorkMonths: { 1: 6 },
        },
        [
          acct("Bo IRA", "ira", 1_000_000, 2),
          acct("Bo Roth IRA", "ira", 1_000_000, 2, "taxFree"),
        ],
        bands(60_000, { rothBracketTarget: 0.1 }),
      ),
      2027,
    );
    cents(
      {
        traditional: y.totalTraditionalWithdrawal,
        roth: y.totalRothWithdrawal,
        tax: y.taxCost,
      },
      { traditional: 10_000, roth: 11_000, tax: 1_000 },
    );
  });

  // Bo's IRA and a 100,000 brokerage; conversions to the top of the 10%
  // band, here 120,000. The draw is 20,000 ÷ 0.9 = 22,222.22 (all within
  // the band on top of the 50,000 of wages). The year's income before the
  // conversion is 50,000 + 22,222.22 = 72,222.22, so the room is
  // 120,000 − 72,222.22 = 47,777.78, its tax 10%: 4,777.78 from the
  // brokerage (a room without the wages would be 97,777.78).
  it("engine/D3-work-pay-conversion [ENG-05] the conversion's room counts the wages: 47,777.78", () => {
    const y = retiredRow(
      years(
        {
          ...WORKING,
          retirementYear: 2027,
          decumulationAnnualExpenses: 40_000,
          retirementYearWorkMonths: { 1: 6 },
        },
        [
          acct("Bo IRA", "ira", 1_000_000, 2),
          acct("Bo brokerage", "brokerage", 100_000, 2, "afterTax"),
        ],
        bands(120_000, {
          enableRothConversions: true,
          rothConversionTarget: 0.1,
        }),
      ),
      2027,
    );
    cents(
      {
        draw: y.totalTraditionalWithdrawal,
        converted: y.rothConversionAmount,
        conversionTax: y.rothConversionTaxCost,
      },
      { draw: 22_222.22, converted: 47_777.78, conversionTax: 4_777.78 },
    );
  });

  // The split year is a tax year with wages: the premium two years on
  // (2029, both on Medicare) reads its MAGI with them (42 USC 1395r(i)).
  // D3-retired-share's household: 2027's RMD alone is 10,000,000 ÷ 23.2 =
  // 431,034.48, in the 410,000–750,000 band (MFJ); with six months of
  // 1,000,000 of pay, 500,000 more, it is past 750,000, the top tier. So
  // 2029's charge is the top tier's, above the charge with no work months.
  it("engine/D3-work-pay-irmaa [ENG-05] two years on, IRMAA reads the split year's MAGI with its wages: the top tier", () => {
    const premium2029 = (workMonths: number | undefined) =>
      retiredRow(
        years(
          {
            ...WORKING,
            currentSalary: 1_000_000,
            retirementYear: 2027,
            decumulationAnnualExpenses: 40_000,
            ...(workMonths === undefined
              ? {}
              : { retirementYearWorkMonths: { 1: workMonths } }),
          },
          [acct("Traditional IRA", "ira", 10_000_000, 1)],
        ),
        2029,
      ).irmaaCost;
    const top = premium2029(6);
    const band = premium2029(undefined);
    if (!(band > 0)) throw new Error("no IRMAA without the wages");
    cents({ higher: top > band ? 1 : 0 }, { higher: 1 });
  });

  // The work months save as a working year does, at their share, credited
  // at the year's start. Bo's pre-tax 401(k) is 20,000 a year and the
  // employer puts in 10% of pay, 10,000. Six work months put in 20,000 ×
  // 6/12 = 10,000 and are matched 10,000 × 6/12 = 5,000. Their wages leave
  // the 10,000 out (W-2): 50,000 − 10,000 = 40,000. The retired share needs
  // 20,000 after tax from Bo's accounts (66: no RMD). On 40,000 of wages
  // the 10% band (to 60,000) has 20,000 left, 18,000 after tax; the last
  // 2,000 at 30% is 2,000 ÷ 0.7 = 2,857.14. So the draw is 22,857.14 and its
  // tax 2,857.14 (saving nothing, 50,000 of wages: 25,714.29 and 5,714.29).
  // The solver sizes the draw to within a cent (gross-up-search.ts), so the
  // row's tax reads 2,857.15: a cent's tolerance.
  const SOLVER_CENT = 0.01;
  const bo401k = withAccountId(acct("Bo 401k", "401k", 0, 2));
  const boIra = () => acct("Bo IRA", "ira", 1_000_000, 2);
  const boSaving = (
    over: Partial<ContributionSpec> = {},
  ): ContributionSpec => ({
    category: "401k",
    name: "Bo 401k",
    method: "fixed_annual",
    value: 20_000,
    salaryFraction: 0,
    baseAnnual: 20_000,
    taxTreatment: "pre_tax",
    personId: 2,
    allocationPriority: 0,
    contributionScaling: "fixed_amount",
    contributionAccountId: 7,
    account: paysInto(bo401k),
    ...over,
  });
  const match401k = (rate: number) => ({
    "401k": rate,
    "403b": 0,
    hsa: 0,
    ira: 0,
    brokerage: 0,
  });
  const workMonths = (
    overrides: Parameters<typeof household>[1],
    accounts = [boIra(), bo401k],
  ) =>
    retiredRow(
      years(
        {
          ...WORKING,
          retirementYear: 2027,
          decumulationAnnualExpenses: 40_000,
          retirementYearWorkMonths: { 2: 6 },
          contributionSpecs: [boSaving()],
          employerMatchRateByCategory: match401k(0.1),
          ...overrides,
        },
        accounts,
        bands(60_000),
      ),
      2027,
    );
  const saved = (y: ReturnType<typeof workMonths>) =>
    y.workContributions ?? { employee: 0, employer: 0 };

  it("engine/D3-work-contributions [ENG-05] six work months put in 10,000, matched 5,000; their 40,000 of wages take the draw to 22,857.14, its tax 2,857.14", () => {
    const y = workMonths({});
    cents(
      { ...saved(y), draw: y.totalTraditionalWithdrawal, tax: y.taxCost },
      { employee: 10_000, employer: 5_000, draw: 22_857.14, tax: 2_857.14 },
      SOLVER_CENT,
    );
  });

  // Over the limit: configured 40,000 a year against the 23,500 limit (no
  // catch-up here), nine work months. Payroll takes 40,000 × 9/12 = 30,000
  // by the end of September but stops at the limit: min(23,500, 30,000) =
  // 23,500 (the limit prorated would be 17,625). The other 30,000 − 23,500 =
  // 6,500 overflows to a brokerage (decision C4), so the work months put in
  // 30,000 of employee money.
  it("engine/D3-work-contributions-limit [ENG-05] nine work months of a 40,000 row stop at the 23,500 limit: min(23,500, 30,000), and 6,500 overflows", () => {
    const y = workMonths({
      retirementYearWorkMonths: { 2: 9 },
      contributionSpecs: [
        boSaving({
          value: 23_500,
          baseAnnual: 23_500,
          configured: { value: 40_000, baseAnnual: 40_000 },
        }),
      ],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23_500,
          "403b": 23_500,
          hsa: 4_300,
          ira: 7_000,
          brokerage: 0,
        },
        currentAge: 78,
      }),
    });
    cents(saved(y).employee, 30_000);
  });

  // The match follows year 0's rule: two 401(k) rows of 13,000 a year, each
  // holding half the employer's 8% of pay (8,000 a year). One is on its
  // job's schedule, 14 of its 26 checks by June 30; the other has none, so
  // its months, 6/12. Employee money 13,000 × 14/26 + 13,000 × 6/12 =
  // 7,000 + 6,500 = 13,500; the match 8,000 × (6/12 + ½ × (14/26 − 6/12)) =
  // 8,000 × 27/52 = 4,153.85.
  it("engine/D3-work-contributions-match [ENG-05] one row by its checks (14/26), one by months (6/12): 13,500 put in, matched 4,153.85", () => {
    const y = workMonths({
      contributionSpecs: [
        boSaving({
          value: 13_000,
          baseAnnual: 13_000,
          employerShare: 0.5,
          partYear: { 2027: { share: 14 / 26 } },
        }),
        boSaving({
          name: "Bo 401k (second row)",
          contributionAccountId: 8,
          value: 13_000,
          baseAnnual: 13_000,
          employerShare: 0.5,
        }),
      ],
      employerMatchRateByCategory: match401k(0.08),
    });
    cents(saved(y), { employee: 13_500, employer: 4_153.85 });
  });

  // A split year runs only the contribution steps of a working year. Its
  // brokerage ramp is reported, never credited (as every retirement
  // year's): the year's balances are the same with a 5,000 ramp.
  it("engine/D3-work-no-ramp [ENG-05] the work months credit no brokerage ramp", () => {
    const end = (ramp: number | undefined) =>
      workMonths({ brokerageContributionRamp: ramp }, [
        boIra(),
        bo401k,
        acct("Bo brokerage", "brokerage", 10_000, 2, "afterTax"),
      ]).allAccountsBalance;
    cents(end(5_000), end(undefined));
  });

  // The year's lump sums are its settlement's: one of 30,000 in both the
  // working and the retirement overrides for 2027 is credited once.
  it("engine/D3-work-lump-sum-once [ENG-05] a lump sum in the split year is credited once: 30,000", () => {
    const lumpSums = [{ amount: 30_000, targetAccount: "401k" as const }];
    const end = (withLumpSum: boolean) =>
      workMonths(
        withLumpSum
          ? {
              accumulationOverrides: [{ year: 2027, lumpSums }],
              decumulationOverrides: [{ year: 2027, lumpSums }],
            }
          : {},
      ).allAccountsBalance;
    cents(end(true) - end(false), 30_000);
  });

  // Ann's job ended in 2026, so 2027 is a gap year for the household; a
  // split retirement year still draws for its retired months' spending
  // only (no gap draw): Bo's 100,000 of pay, the draw and tax as above.
  it("engine/D3-work-no-gap-draw [ENG-05] a gap year's split year takes no gap draw: the draw 22,857.14, its tax 2,857.14", () => {
    const y = workMonths({
      currentSalary: 150_000,
      salaryByPerson: { 1: 50_000, 2: 100_000 },
      workingYearsByPerson: { 1: { start: null, end: 2026 } },
    });
    cents(
      {
        employee: saved(y).employee,
        draw: y.totalTraditionalWithdrawal,
        tax: y.taxCost,
      },
      { employee: 10_000, draw: 22_857.14, tax: 2_857.14 },
      SOLVER_CENT,
    );
  });

  // Money never crosses parent categories: the work months' credits are
  // Portfolio money when their spec pays a Portfolio account. Bo's 401(k)
  // here is Portfolio's and his IRA holds 5,000 of retirement money; no
  // match. The retired share needs 20,000, so the draw is the IRA's 5,000
  // and no more: the 10,000 the six months put in stays in the Portfolio
  // 401(k) (drawing it too would take 15,000).
  it("engine/D3-work-portfolio-credit [ENG-05] the draw never takes a Portfolio spec's work-month credit: 5,000 from the IRA", () => {
    const portfolio401k = withAccountId({
      ...acct("Bo 401k", "401k", 0, 2),
      parentCategory: "Portfolio",
    });
    const y = workMonths(
      {
        contributionSpecs: [
          boSaving({
            parentCategory: "Portfolio",
            account: paysInto(portfolio401k),
          }),
        ],
        employerMatchRateByCategory: match401k(0),
      },
      [acct("Bo IRA", "ira", 5_000, 2), portfolio401k],
    );
    cents(
      { employee: saved(y).employee, draw: y.totalTraditionalWithdrawal },
      { employee: 10_000, draw: 5_000 },
    );
  });
});

describe("answer key: each earner's own work months in a split year (D3)", () => {
  // Two earners retire in 2027: Ann's job ends June 30 (6 work months), Bo's
  // March 31 (3). The year's retired months are the last earner's: July–
  // December, so it spends 40,000 × 6/12 = 20,000. Each is paid their own
  // months: Ann 60,000 × 6/12 + Bo 120,000 × 3/12 = 30,000 + 30,000 =
  // 60,000 (one household share, 6/12 of 180,000, would pay 90,000).
  const twoEarners = (extra: Parameters<typeof household>[1] = {}) =>
    retiredRow(
      years({
        ...WORKING,
        currentSalary: 180_000,
        salaryByPerson: { 1: 60_000, 2: 120_000 },
        retirementYear: 2027,
        decumulationAnnualExpenses: 40_000,
        retirementYearWorkMonths: { 1: 6, 2: 3 },
        ...extra,
      }),
      2027,
    );

  it("engine/D3-two-earners [ENG-05] June and March: the year spends 20,000; Ann is paid 30,000 and Bo 30,000", () => {
    const y = twoEarners();
    cents(
      { spending: y.projectedExpenses, pay: y.workPay?.total ?? 0 },
      { spending: 20_000, pay: 60_000 },
    );
    expect(y.workPay?.byPerson).toEqual({ 1: 30_000, 2: 30_000 });
  });

  // Each is paid Social Security for their own retired months: Ann's 12,000
  // × 6/12 = 6,000 and Bo's 24,000 (claimed at 62) × 9/12 = 18,000, from
  // April: 24,000 (one household share, 6/12, would dock Bo's April–June).
  // Someone with no work months in the year is retired all of it.
  it("engine/D3-two-earners-ss [ENG-05] each earner's Social Security is paid for their own retired months: 6,000 + 18,000", () => {
    const entries = [
      { personId: 1, personName: "Ann", birthYear: 1948, startAge: 70 },
      { personId: 2, personName: "Bo", birthYear: 1961, startAge: 62 },
    ];
    const ss = [12_000, 24_000];
    const socialSecurityEntries = entries.map((e, i) => ({
      ...e,
      annualAmount: ss[i]!,
    }));
    const paid = (y: ReturnType<typeof twoEarners>, personId: number) =>
      y.ssIncomeByPerson?.find((e) => e.personId === personId)?.amount;
    const both = twoEarners({ socialSecurityEntries });
    const annOnly = twoEarners({
      socialSecurityEntries,
      retirementYearWorkMonths: { 1: 6 },
    });
    cents(
      {
        ann: paid(both, 1) ?? Number.NaN,
        bo: paid(both, 2) ?? Number.NaN,
        boRetiredAllYear: paid(annOnly, 2) ?? Number.NaN,
      },
      { ann: 6_000, bo: 18_000, boRetiredAllYear: 24_000 },
    );
  });

  // Months are 0 to 12 and a number; two earners' months need each one's
  // pay (`salaryByPerson`) to pay each their own.
  it("engine/D3-work-months-checked [ENG-05] 13, −1 and NaN months, or two earners with no pay of their own, stop the run", () => {
    const run = (extra: Parameters<typeof household>[1]) => () =>
      years({ ...WORKING, retirementYear: 2027, ...extra });
    for (const months of [13, -1, Number.NaN])
      expect(run({ retirementYearWorkMonths: { 1: months } })).toThrow(
        /work months/,
      );
    expect(run({ retirementYearWorkMonths: { 1: 6, 2: 3 } })).toThrow(
      /work months/,
    );
    expect(run({ retirementYearWorkMonths: { 1: 0 } })).not.toThrow();
    expect(run({ retirementYearWorkMonths: { 1: 12 } })).not.toThrow();
    // Year 0's are inside its 10 months left (as of March 7).
    const year0 = (months: number) => () =>
      years({
        ...WORKING,
        retirementYear: 2026,
        retirementYearWorkMonths: { 1: months },
      });
    expect(year0(11)).toThrow(/work months must each be 0 to 10/);
    expect(year0(10)).not.toThrow();
    // A start of work in year 0 is whole months into it, 0 to 11, for one
    // of the household's people.
    for (const start of [12, -1, 1.5])
      expect(run({ firstYearJobStarts: { 1: start } })).toThrow(/job starts/);
    expect(run({ firstYearJobStarts: { 3: 2 } })).toThrow(
      /isn't among the household's people/,
    );
    expect(run({ firstYearJobStarts: { 1: 2 } })).not.toThrow();
    // Year 0's wages before the plan are an amount, 0 or more, for one of
    // the household's people.
    for (const wages of [-1, Number.NaN, Infinity])
      expect(run({ firstYearWagesBefore: { 1: wages } })).toThrow(
        /wages before the plan/,
      );
    expect(run({ firstYearWagesBefore: { 3: 100 } })).toThrow(
      /isn't among the household's people/,
    );
    expect(run({ firstYearWagesBefore: { 1: 20_000 } })).not.toThrow();
  });
});

describe("answer key: retiring this year with no earner (EN3)", () => {
  // Retirement year 2026 = year 0, nobody earns (no salary). The year is a
  // retirement year, as it is for a household already retired (engine/D2-retired):
  // it spends its 10 months left, 40,000 × 10/12 = 33,333.33, a draw of
  // 33,333.33 ÷ 0.8 = 41,666.66 (the solver's cent, as D2-retired), taxed
  // at the flat 20%: 8,333.33. The draw covers the RMD, a whole year's (the
  // law sizes it from last Dec 31's balance and never prorates it):
  // 1,000,000 ÷ 24.1 = 41,493.78 (Pub 590-B Table II, owner 78, spouse 65).
  it("engine/EN3 [ENG-04] year 0 with nobody paid is a retirement year: 33,333.33 spent, a 41,666.66 draw, the RMD 41,493.78, tax 8,333.33", () => {
    const y0 = retiredRow(
      years({ decumulationAnnualExpenses: 40_000, retirementYear: 2026 }),
      2026,
    );
    cents(
      {
        spending: y0.projectedExpenses,
        draw: y0.totalWithdrawal,
        rmd: y0.rmdAmount,
        tax: y0.taxCost,
      },
      { spending: 33_333.33, draw: 41_666.66, rmd: 41_493.78, tax: 8_333.33 },
    );
  });

  // It is warned that the whole projection is retired; a year-0 retiree
  // with work months in year 0 works part of it (UD-02), so it isn't. Pay
  // with no work months is left out of a retirement year, so that one is.
  it("engine/EN3-warning [ENG-04] only a projection retired from year 0 with none of it worked is warned it is all retirement", () => {
    const warned = (overrides: Parameters<typeof household>[1]) =>
      calculateProjection(
        household(IRA(), { retirementYear: 2026, ...overrides }),
      ).warnings.some((w) => w.includes("entire projection"));
    expect(warned({})).toBe(true);
    expect(warned({ currentSalary: 100_000 })).toBe(true);
    expect(
      warned({ currentSalary: 100_000, retirementYearWorkMonths: { 1: 4 } }),
    ).toBe(false);
  });
});

describe("answer key: a paid year-0 retirement split at the job's end month (Q-EN3-YEAR0-SPLIT)", () => {
  // Retirement year 2026 = year 0. As of March 7, year 0 has 10 months left,
  // March–December. The job ends June 30, so the payload sends year 0's work
  // months inside those 10: March–June, 4. The year then runs as D3's split
  // year from the as-of date: 4 work months paid, then 6 retired months,
  // July–December, that spend and draw. Pay 120,000 × 4/12 = 40,000 (not
  // drawn). Spending 40,000 × 6/12 = 20,000.
  const split = (overrides: Parameters<typeof household>[1] = {}) =>
    years(
      {
        ...WORKING,
        currentSalary: 120_000,
        retirementYear: 2026,
        decumulationAnnualExpenses: 40_000,
        retirementYearWorkMonths: { 1: 4 },
        ...overrides,
      },
      IRA(),
      bands(60_000),
    );
  const shares = (ys: EngineYearProjection[]) => {
    const y = retiredRow(ys, 2026);
    return {
      share: y.proRateFraction ?? 1,
      pay: y.workPay?.total ?? 0,
      spending: y.projectedExpenses,
    };
  };
  it("engine/Y0-split [ENG-04] year 0 is retired: 4 work months paid 40,000, 6 retired months spend 20,000", () => {
    cents(shares(split()), { share: 0.5, pay: 40_000, spending: 20_000 });
  });

  // The RMD is the year's whole one (decision D5 takes it in a working year
  // too): Ann 78, Bo 65, Table II, 1,000,000 ÷ 24.1 = 41,493.78. It covers
  // the 20,000 need, so the draw is the RMD. Brackets 10% to 60,000, then
  // 30%, no deduction; the draw's tax stacks on the whole year's wages:
  // the 40,000 of March–June and the 20,000 of January–February,
  // 120,000 × 6/12 = 60,000:
  // (6,000 + 30% × (101,493.78 − 60,000)) − 6,000 = 12,448.13.
  it("engine/Y0-split-rmd [ENG-04] the year's whole RMD, 41,493.78, is the draw, its tax stacked on the whole year's wages: 12,448.13", () => {
    const y = retiredRow(split(), 2026);
    cents(
      { rmd: y.rmdAmount, draw: y.totalTraditionalWithdrawal, tax: y.taxCost },
      { rmd: 41_493.78, draw: 41_493.78, tax: 12_448.13 },
    );
  });

  // As of January 10 (day ≤ 15) year 0 has all 12 months left, and the job's
  // January–June are its 6 work months: pay 120,000 × 6/12 = 60,000,
  // spending 40,000 × 6/12 = 20,000. No cliff at January 15: the pay counts
  // as it does from January 16 on.
  it("engine/Y0-split-january [ENG-04] as of January 10, 6 work months paid 60,000, 6 retired months spend 20,000", () => {
    const y = split({
      asOfDate: new Date(2026, 0, 10),
      retirementYearWorkMonths: { 1: 6 },
    });
    cents(shares(y), { share: 0.5, pay: 60_000, spending: 20_000 });
  });

  // The work months save as a working year does, at their share (D3): Bo's
  // 401(k) of 20,000 a year with no job's schedule puts in 20,000 × 4/12 =
  // 6,666.67, and the 10% match on the 120,000 salary 12,000 × 4/12 =
  // 4,000.
  const savingYear = () => {
    const bo401k = withAccountId(acct("Bo 401k", "401k", 0, 2));
    return retiredRow(
      years(
        {
          ...WORKING,
          currentSalary: 120_000,
          retirementYear: 2026,
          decumulationAnnualExpenses: 40_000,
          retirementYearWorkMonths: { 2: 4 },
          contributionSpecs: [
            {
              category: "401k",
              name: "Bo 401k",
              method: "fixed_annual",
              value: 20_000,
              salaryFraction: 0,
              baseAnnual: 20_000,
              taxTreatment: "pre_tax",
              personId: 2,
              allocationPriority: 0,
              contributionScaling: "fixed_amount",
              contributionAccountId: 7,
              account: paysInto(bo401k),
            },
          ],
          employerMatchRateByCategory: {
            "401k": 0.1,
            "403b": 0,
            hsa: 0,
            ira: 0,
            brokerage: 0,
          },
        },
        [acct("Bo IRA", "ira", 1_000_000, 2), bo401k],
      ),
      2026,
    );
  };
  it("engine/Y0-split-saving [ENG-04] 4 work months put in 6,666.67, matched 4,000", () => {
    const y = savingYear();
    cents(y.workContributions ?? { employee: 0, employer: 0 }, {
      employee: 6_666.67,
      employer: 4_000,
    });
  });

  // The row records the work months' saving as a working year's row does:
  // Bo's 401(k) part and its slice hold the 6,666.67 and the 4,000 match,
  // and the row states the work months' share of the year, 4/12 (March–June
  // of the 10 months left; the spending share is the other 6/12).
  it("engine/Y0-split-saving-record [ENG-04] Bo's 401(k) records 6,666.67 put in and 4,000 matched; the work share is 4/12", () => {
    const y = savingYear();
    const part = y.individualAccountBalances.find((r) => r.name === "Bo 401k");
    const slice = y.sliceTotals.find((s) => s.category === "401k");
    cents(
      {
        part: part?.contribution ?? 0,
        partMatch: part?.employerMatch ?? 0,
        slice: slice?.contribution ?? 0,
        sliceMatch: slice?.employerMatch ?? 0,
        workShare: y.workShare ?? 0,
      },
      {
        part: 6_666.67,
        partMatch: 4_000,
        slice: 6_666.67,
        sliceMatch: 4_000,
        workShare: 4 / 12,
      },
    );
  });

  // A Portfolio brokerage row of 12,000 a year that continues after
  // retirement, as of March 7 (10 months left): the 4 work months save
  // 12,000 × 4/12 = 4,000 into the balance, and the 6 retired months report
  // 12,000 × 6/12 = 6,000 (never added to balances). The months before the
  // plan count neither. The part records the plan's 10,000, all of it the
  // row's own money.
  it("engine/Y0-split-portfolio-row [ENG-04] a continuing Portfolio row saves 4,000 in the work months and reports 6,000: the part records 10,000", () => {
    const boBrokerage = withAccountId({
      ...acct("Bo brokerage", "brokerage", 0, 2, "afterTax"),
      parentCategory: "Portfolio",
    });
    const y = retiredRow(
      years(
        {
          ...WORKING,
          currentSalary: 120_000,
          retirementYear: 2026,
          decumulationAnnualExpenses: 40_000,
          retirementYearWorkMonths: { 2: 4 },
          contributionSpecs: [
            {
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
              retirementBehavior: "continues_after_retirement",
              contributionAccountId: 8,
              account: paysInto(boBrokerage),
            },
          ],
        },
        [acct("Bo IRA", "ira", 1_000_000, 2), boBrokerage],
      ),
      2026,
    );
    const slice = y.sliceTotals.find((s) => s.category === "brokerage");
    cents(
      {
        saved: y.workContributions?.employee ?? 0,
        reported: y.brokerageContribution,
        contribution: slice?.contribution ?? 0,
        intentional: slice?.intentionalContribution ?? 0,
        balance: slice?.balance ?? 0,
      },
      {
        saved: 4_000,
        reported: 6_000,
        contribution: 10_000,
        intentional: 10_000,
        balance: 4_000,
      },
    );
  });

  // The whole tax year later years read (IRMAA two years on): the months
  // before the plan were worked too, so the wages run at their work months'
  // rate over them, and the draws stand as they are. As of October 1 (3
  // months left), Ann works October–November at 290,000 a year: 48,333.33
  // of wages, January–November 290,000 × 11/12 = 265,833.33. No spending,
  // no tax, Bo's IRA only (no RMD). 2028 reads 265,833.33: over 218,000,
  // the first MFJ tier, 1,148.40 a person (CMS26), 2,296.80 (the whole
  // year's 290,000 would be the second tier, 5,769.60).
  it("engine/Y0-split-record [RET-16] 2028 reads year 0's wages over January–November, 265,833.33: 2,296.80", () => {
    const ys = years(
      {
        ...WORKING,
        currentSalary: 290_000,
        retirementYear: 2026,
        decumulationAnnualExpenses: 0,
        asOfDate: new Date(2026, 9, 1),
        retirementYearWorkMonths: { 1: 2 },
      },
      [acct("Bo IRA", "ira", 2_000_000, 2)],
      taxRates({
        taxBrackets: [{ threshold: 0, baseWithholding: 0, rate: 0 }],
        standardDeduction: undefined,
      }),
    );
    cents({ y2028: retiredRow(ys, 2028).irmaaCost }, { y2028: 2_296.8 });
  });

  // Each earner's months before the plan run at their own pay's rate. As of
  // April 1 (9 months left, January–March before the plan), Ann works
  // April–November at 240,000 a year, 160,000, and Bo April–June at
  // 120,000, 30,000. Ann's year is January–November, 160,000 × 11/8 =
  // 220,000; Bo's January–June, 30,000 × 6/3 = 60,000: 280,000. 2028 reads
  // it: over 274,000, the second MFJ tier, 5,769.60 (the household's
  // 190,000 × 11/8 = 261,250 would be the first, 2,296.80).
  it("engine/Y0-split-record-two-earners [RET-16] 2028 reads each earner's own year 0: 220,000 + 60,000 = 280,000, 5,769.60", () => {
    const ys = years(
      {
        ...WORKING,
        currentSalary: 360_000,
        salaryByPerson: { 1: 240_000, 2: 120_000 },
        retirementYear: 2026,
        decumulationAnnualExpenses: 0,
        asOfDate: new Date(2026, 3, 1),
        retirementYearWorkMonths: { 1: 8, 2: 3 },
      },
      [acct("Bo IRA", "ira", 2_000_000, 2)],
      taxRates({
        taxBrackets: [{ threshold: 0, baseWithholding: 0, rate: 0 }],
        standardDeduction: undefined,
      }),
    );
    cents({ y2028: retiredRow(ys, 2028).irmaaCost }, { y2028: 5_769.6 });
  });

  // A first job starting in year 0 is worked from its start only. As of
  // April 1, Ann works April–November at 300,000 a year: 200,000. Her job
  // started February 1, so her year is February–November, 200,000 × 10/8 =
  // 250,000: over 218,000, the first MFJ tier, 2,296.80 (January–November,
  // 275,000, would be the second, 5,769.60). A job starting June 1 has no
  // months before the plan: June–November, 150,000, under 218,000: none.
  it("engine/Y0-split-record-job-start [RET-16] a first job starting in year 0 counts from its start: 250,000, 2,296.80; from June, 150,000, none", () => {
    const irmaa2028 = (start: number, months: number) =>
      retiredRow(
        years(
          {
            ...WORKING,
            currentSalary: 300_000,
            retirementYear: 2026,
            decumulationAnnualExpenses: 0,
            asOfDate: new Date(2026, 3, 1),
            retirementYearWorkMonths: { 1: months },
            firstYearJobStarts: { 1: start },
          },
          [acct("Bo IRA", "ira", 2_000_000, 2)],
          taxRates({
            taxBrackets: [{ threshold: 0, baseWithholding: 0, rate: 0 }],
            standardDeduction: undefined,
          }),
        ),
        2028,
      ).irmaaCost;
    cents(
      { february: irmaa2028(1, 8), june: irmaa2028(5, 6) },
      { february: 2_296.8, june: 0 },
    );
  });
});

describe("answer key: a retirement year with no work months reports its ramp apart", () => {
  // Retired from 2026 with no work months. Bo's Portfolio brokerage row of
  // 12,000 a year continues after retirement, and the brokerage ramp is
  // 1,000 a year. 2027 (year 1) reports both, never added to balances: the
  // row's 12,000 (no limit growth) and the ramp's 1,000 × 1 = 1,000. The part
  // records 13,000 in, as a split year's does: 12,000 of it the row's own
  // money, 1,000 the ramp. Own saving (contribution less ramp) is 12,000.
  it("engine/ramp-plain-retired [ENG-12] 2027 reports 13,000: the row's own 12,000 and the 1,000 ramp apart", () => {
    const boBrokerage = withAccountId({
      ...acct("Bo brokerage", "brokerage", 0, 2, "afterTax"),
      parentCategory: "Portfolio",
    });
    const y = retiredRow(
      years(
        {
          ...WORKING,
          retirementYear: 2026,
          decumulationAnnualExpenses: 40_000,
          brokerageContributionRamp: 1_000,
          contributionSpecs: [
            {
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
              retirementBehavior: "continues_after_retirement",
              contributionAccountId: 8,
              account: paysInto(boBrokerage),
            },
          ],
        },
        [acct("Bo IRA", "ira", 1_000_000, 2), boBrokerage],
      ),
      2027,
    );
    const part = y.individualAccountBalances.find(
      (r) => r.name === "Bo brokerage",
    );
    const slice = y.sliceTotals.find((s) => s.category === "brokerage");
    const fields = (row: typeof part | typeof slice) => ({
      contribution: row?.contribution ?? 0,
      intentional: row?.intentionalContribution ?? 0,
      ramp: row?.rampContribution ?? 0,
    });
    const recorded = { contribution: 13_000, intentional: 12_000, ramp: 1_000 };
    cents({ reported: y.brokerageContribution }, { reported: 13_000 });
    cents(fields(part), recorded);
    cents(fields(slice), recorded);
  });

  // The same row, retired since 2013 and seen as of April 1 (9 months
  // left). Year 0 counts only its months in the plan, as its spending does:
  // 2026 reports 12,000 × 9/12 = 9,000, all of it the row's own money. Year 0
  // has no ramp.
  it("engine/Y0-retired-portfolio-row [ENG-05] a retired year 0 as of April 1 reports 9 months of a 12,000 continuing row: 9,000", () => {
    const boBrokerage = withAccountId({
      ...acct("Bo brokerage", "brokerage", 0, 2, "afterTax"),
      parentCategory: "Portfolio",
    });
    const y = retiredRow(
      years(
        {
          asOfDate: new Date(2026, 3, 1),
          decumulationAnnualExpenses: 40_000,
          contributionSpecs: [
            {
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
              retirementBehavior: "continues_after_retirement",
              contributionAccountId: 8,
              account: paysInto(boBrokerage),
            },
          ],
        },
        [acct("Bo IRA", "ira", 1_000_000, 2), boBrokerage],
      ),
      2026,
    );
    const part = y.individualAccountBalances.find(
      (r) => r.name === "Bo brokerage",
    );
    cents(
      {
        reported: y.brokerageContribution,
        intentional: part?.intentionalContribution ?? 0,
      },
      { reported: 9_000, intentional: 9_000 },
    );
  });
});

describe("answer key: a continuing Portfolio row over its limit in a part year (decision C4)", () => {
  // Bo's Portfolio IRA row continues after retirement: configured 10,000 a
  // year, capped at the 7,000 IRA limit (no catch-up, no limit growth unless
  // a case says so). Its money over the limit is reported to the Portfolio
  // brokerage. The limit is the calendar year's: the retired months take
  // what is left of the year's capped money after what the row held before
  // them, at most the configured money over them.
  const boPortfolio = (category: "ira" | "brokerage", parent = "Portfolio") =>
    withAccountId({
      ...acct(
        `Bo ${parent} ${category}`,
        category,
        0,
        2,
        category === "ira" ? "taxFree" : "afterTax",
      ),
      parentCategory: parent,
    });
  const iraRow = (
    ira: ReturnType<typeof boPortfolio>,
    over: Partial<ContributionSpec> = {},
  ): ContributionSpec => ({
    category: "ira",
    name: "Bo Portfolio ira",
    method: "fixed_annual",
    value: 7_000,
    salaryFraction: 0,
    baseAnnual: 7_000,
    configured: { value: 10_000, baseAnnual: 10_000 },
    taxTreatment: "tax_free",
    personId: 2,
    allocationPriority: 0,
    contributionScaling: "fixed_dollars",
    parentCategory: "Portfolio",
    retirementBehavior: "continues_after_retirement",
    contributionAccountId: 9,
    account: paysInto(ira),
    ...over,
  });
  const noCatchUp = capsFromBaseLimits({
    baseLimits: {
      "401k": 23_500,
      "403b": 23_500,
      hsa: 4_300,
      ira: 7_000,
      brokerage: 0,
    },
    currentAge: 78,
  });
  /** Year `year`'s money each Portfolio part records: the IRA's, the
   *  brokerage's (the money over the limit) and, with `others`, the IRA
   *  parts of those rows too. */
  function recorded(
    overrides: Parameters<typeof household>[1],
    year: number,
    row: Partial<ContributionSpec> = {},
    others: (
      ira: ReturnType<typeof boPortfolio>,
    ) => ContributionSpec[] = () => [],
  ) {
    const ira = boPortfolio("ira");
    const retirementIra = boPortfolio("ira", "Retirement");
    const brokerage = boPortfolio("brokerage");
    const y = years(
      {
        decumulationAnnualExpenses: 40_000,
        irsLimitCaps: noCatchUp,
        contributionSpecs: [iraRow(ira, row), ...others(retirementIra)],
        ...overrides,
      },
      [acct("Bo IRA", "ira", 1_000_000, 2), ira, retirementIra, brokerage],
    ).find((r) => r.year === year)!;
    const part = (name: string) =>
      y.individualAccountBalances.find((r) => r.name === name)?.contribution ??
      0;
    return {
      ira: part("Bo Portfolio ira") + part("Bo Retirement ira"),
      brokerage: part("Bo Portfolio brokerage"),
    };
  }

  // Bo retires in 2027 after 3 work months. The work months save as a
  // working year: min(7,000, 10,000 × 3/12) = 2,500 to the IRA, none over.
  // The 9 retired months take what is left of the year's 7,000:
  // min(10,000 × 9/12, 7,000 − 2,500) = 4,500, and
  // 10,000 × 9/12 − 4,500 = 3,000 is over. The IRA records 7,000 for the
  // year, the brokerage 3,000.
  it("engine/C4-decum-split [ENG-05] 3 work months save 2,500; the 9 retired months report 4,500 to the IRA and 3,000 over: 7,000 for the year", () => {
    cents(
      recorded(
        {
          ...WORKING,
          retirementYear: 2027,
          retirementYearWorkMonths: { 2: 3 },
        },
        2027,
      ),
      { ira: 7_000, brokerage: 3_000 },
    );
  });

  // Retired since 2013, seen as of April 1 (9 months left). The 3 months
  // before the plan held min(7,000, 10,000 × 3/12) = 2,500 of the year's
  // limit, so the 9 months report min(10,000 × 9/12, 7,000 − 2,500) = 4,500
  // to the IRA and 7,500 − 4,500 = 3,000 over. A working year 0 as of
  // April 1 saves the same row the same: 4,500 and 3,000.
  it("engine/C4-decum-y0 [ENG-05] a retired year 0 as of April 1 reports 4,500 to the IRA and 3,000 over, as a working year 0 saves", () => {
    const asOf = { asOfDate: new Date(2026, 3, 1) };
    cents(recorded(asOf, 2026), { ira: 4_500, brokerage: 3_000 });
    cents(recorded({ ...asOf, ...WORKING }, 2026), {
      ira: 4_500,
      brokerage: 3_000,
    });
  });

  // Limits grow 3% a year; the row keeps its dollars (fixed_dollars). Bo
  // retires in 2031 (year 5) after 3 work months. The year's IRA limit is
  // 7,000 × 1.03^5 = 8,114.92 (to the cent). The work months save
  // min(8,114.92, 10,000 × 3/12) = 2,500. The 9 retired months take
  // min(10,000 × 9/12, 8,114.92 − 2,500) = 5,614.92, and
  // 7,500 − 5,614.92 = 1,885.08 is over. The IRA records 8,114.92.
  it("engine/C4-decum-growth [ENG-05] a split year 5 at 3% limit growth: the retired months take 5,614.92 of the year's 8,114.92 limit, 1,885.08 over", () => {
    cents(
      recorded(
        {
          ...WORKING,
          retirementYear: 2031,
          projectionEndYear: 2032,
          retirementYearWorkMonths: { 2: 3 },
          limitGrowthRate: 0.03,
        },
        2031,
      ),
      { ira: 8_114.92, brokerage: 1_885.08 },
    );
  });

  // Bo also has a Retirement IRA row of 7,000 that stops at his retirement.
  // The two rows share his 7,000 IRA limit: configured 17,000, each kept at
  // 7,000/17,000 of its money, 2,882.35 and 4,117.65 (the cap pass's
  // figures, which the specs carry). 2027, 3 work months: the Retirement
  // row saves min(2,882.35, 7,000 × 3/12) = 1,750, the Portfolio row
  // min(4,117.65, 10,000 × 3/12) = 2,500. The 9 retired months take what the
  // year's 7,000 leaves after both rows' money: min(7,500, 7,000 − 1,750 −
  // 2,500) = 2,750, and 7,500 − 2,750 = 4,750 is over. The year's IRA money
  // is 1,750 + 2,500 + 2,750 = 7,000, the limit.
  it("engine/C4-decum-shared [ENG-05] a shared IRA limit: the retired months take the 2,750 both rows leave, the year's IRA money 7,000, 4,750 over", () => {
    cents(
      recorded(
        {
          ...WORKING,
          retirementYear: 2027,
          retirementYearWorkMonths: { 2: 3 },
        },
        2027,
        { value: 4_117.65, baseAnnual: 4_117.65 },
        (retirementIra) => [
          iraRow(retirementIra, {
            name: "Bo Retirement ira",
            value: 2_882.35,
            baseAnnual: 2_882.35,
            configured: { value: 7_000, baseAnnual: 7_000 },
            parentCategory: "Retirement",
            retirementBehavior: "stops_at_owner_retirement",
            contributionAccountId: 10,
          }),
        ],
      ),
      { ira: 7_000, brokerage: 4_750 },
    );
  });

  // A family HSA limit of 8,000 that Ann and Bo share (married, family
  // coverage, no catch-up). Bo's Retirement HSA row of 8,000 stops at his
  // retirement; Ann's Portfolio HSA row of 8,000 continues. Each is kept at
  // 4,000 (the cap pass's figures). Ann stopped work in 2026; Bo retires in
  // 2027 after 3 work months, which save min(8,000, 8,000 × 3/12) = 2,000 of
  // his row and none of Ann's (she is away). Her 9 retired months take what
  // the year's family limit leaves: min(8,000 × 9/12, 8,000 − 2,000) =
  // 6,000, none over. The year's HSA money is 8,000, the limit.
  it("engine/C4-decum-family [ENG-05] a shared family HSA limit: Ann's retired months take the 6,000 Bo's work months leave, none over", () => {
    const hsa = (name: string, personId: number, parentCategory: string) =>
      withAccountId({
        ...acct(name, "hsa", 0, personId, "hsa"),
        parentCategory,
      });
    const annHsa = hsa("Ann Portfolio hsa", 1, "Portfolio");
    const boHsa = hsa("Bo Retirement hsa", 2, "Retirement");
    const brokerage = boPortfolio("brokerage");
    const hsaRow = (
      account: ReturnType<typeof hsa>,
      over: Partial<ContributionSpec>,
    ): ContributionSpec =>
      iraRow(boPortfolio("ira"), {
        category: "hsa",
        value: 4_000,
        baseAnnual: 4_000,
        configured: { value: 8_000, baseAnnual: 8_000 },
        taxTreatment: "hsa",
        hsaCoverageType: "family",
        account: paysInto(account),
        ...over,
      });
    const y = years(
      {
        ...WORKING,
        currentSalary: 180_000,
        salaryByPerson: { 1: 60_000, 2: 120_000 },
        workingYearsByPerson: { 1: { start: null, end: 2026 } },
        retirementYear: 2027,
        retirementYearWorkMonths: { 2: 3 },
        decumulationAnnualExpenses: 40_000,
        irsLimitCaps: capsFromBaseLimits({
          baseLimits: { hsa: 8_000 },
          currentAge: 78,
        }),
        contributionSpecs: [
          hsaRow(annHsa, { name: "Ann Portfolio hsa", personId: 1 }),
          hsaRow(boHsa, {
            name: "Bo Retirement hsa",
            parentCategory: "Retirement",
            retirementBehavior: "stops_at_owner_retirement",
            contributionAccountId: 10,
          }),
        ],
      },
      [acct("Bo IRA", "ira", 1_000_000, 2), annHsa, boHsa, brokerage],
    ).find((r) => r.year === 2027)!;
    const part = (name: string) =>
      y.individualAccountBalances.find((r) => r.name === name)?.contribution ??
      0;
    cents(
      {
        ann: part("Ann Portfolio hsa"),
        bo: part("Bo Retirement hsa"),
        brokerage: part("Bo Portfolio brokerage"),
      },
      { ann: 6_000, bo: 2_000, brokerage: 0 },
    );
  });

  // Under its limit (5,000 a year): 3 work months save 1,250, the 9 retired
  // months report 5,000 × 9/12 = 3,750, none over.
  it("engine/C4-decum-under [ENG-05] a row under its limit reports its share of the year, none over", () => {
    cents(
      recorded(
        {
          ...WORKING,
          retirementYear: 2027,
          retirementYearWorkMonths: { 2: 3 },
        },
        2027,
        { value: 5_000, baseAnnual: 5_000, configured: undefined },
      ),
      { ira: 5_000, brokerage: 0 },
    );
  });

  // Ann stopped work in 2026; Bo retires in 2027 after 3 work months. Ann's
  // Portfolio brokerage row of 12,000 a year follows pay (a brokerage's
  // scaling) and continues after retirement. Ann is away in 2027's work
  // months, so they save none of it; the 9 retired months report
  // 12,000 × 9/12 = 9,000 (no limit growth, and with no wages a row that
  // follows pay grows with the limits). No IRS limit, so none over.
  it("engine/C4-decum-away [ENG-05] an earner away in the split year: her continuing brokerage row reports 9,000 for the retired months", () => {
    const annBrokerage = withAccountId({
      ...acct("Ann brokerage", "brokerage", 0, 1, "afterTax"),
      parentCategory: "Portfolio",
    });
    const y = retiredRow(
      years(
        {
          ...WORKING,
          currentSalary: 180_000,
          salaryByPerson: { 1: 60_000, 2: 120_000 },
          workingYearsByPerson: { 1: { start: null, end: 2026 } },
          retirementYear: 2027,
          retirementYearWorkMonths: { 2: 3 },
          decumulationAnnualExpenses: 40_000,
          contributionSpecs: [
            {
              category: "brokerage",
              name: "Ann brokerage",
              method: "fixed_annual",
              value: 12_000,
              salaryFraction: 0,
              baseAnnual: 12_000,
              taxTreatment: "after_tax",
              personId: 1,
              allocationPriority: 0,
              parentCategory: "Portfolio",
              retirementBehavior: "continues_after_retirement",
              contributionAccountId: 8,
              account: paysInto(annBrokerage),
            },
          ],
        },
        [acct("Bo IRA", "ira", 1_000_000, 2), annBrokerage],
      ),
      2027,
    );
    const part = y.individualAccountBalances.find(
      (r) => r.name === "Ann brokerage",
    );
    cents({ reported: part?.contribution ?? 0 }, { reported: 9_000 });
  });

  // A year-0 retirement, its rows built by the cap pass (capEffectiveContribs
  // on a year's pay, withLeftThisYear on this year's checks). Bo's biweekly
  // job ends June 30: 13 of the year's 26 checks, 7 paid by April 1. The
  // payload sends 3 work months (April–June); the 6 retired months are
  // July–December.
  function year0Split(jobId: number | null) {
    const job = {
      id: 30,
      personId: 2,
      payPeriod: "biweekly" as const,
      startDate: "2020-01-01",
      endDate: "2026-06-30",
      isSpeculative: false,
      anchorPayDate: null,
      bonusMonth: null,
      bonusDayOfMonth: null,
    };
    const pay = { job, salary: 100_000, bonusGross: 0, totalComp: 100_000 };
    const capHousehold = {
      people: [{ id: 2, birthYear: 1961 }],
      limits: { ira_limit: 7_000, ira_catchup_limit: 0 },
      filingStatus: "MFJ",
      taxYear: 2026,
      asOf: new Date(2026, 3, 1),
    };
    const row = {
      id: 1,
      personId: 2,
      jobId,
      performanceAccountId: null,
      accountType: "ira",
      contributionMethod: "fixed_annual" as const,
      contributionValue: "10000",
      taxTreatment: "tax_free",
      employerMatchType: null,
      employerMatchValue: null,
      employerMaxMatchPct: null,
      isPayrollDeducted: false,
      ownership: "individual" as const,
    };
    const capped = capEffectiveContribs([row], {
      ...capHousehold,
      activeJobs: [job],
      jobSalaries: [pay],
    });
    const [spec] = withLeftThisYear(capped, capHousehold, [job], [pay]);
    return recorded(
      {
        ...WORKING,
        asOfDate: new Date(2026, 3, 1),
        retirementYear: 2026,
        retirementYearWorkMonths: { 2: 3 },
      },
      2026,
      {
        value: spec!.cap!.cappedAnnual,
        baseAnnual: spec!.cap!.cappedAnnual,
        configured: { value: 10_000, baseAnnual: spec!.cap!.annual },
        ...(spec!.partYear && { partYear: spec!.partYear }),
      },
    );
  }

  // The row on the job: this year's 13 checks carry 10,000 × 13/26 = 5,000,
  // under the limit, so the 6 left after April 1 put in
  // 5,000 × 6/13 = 2,307.69 in the work months. The checks hold 5,000 of the
  // year's 7,000, so the retired months take min(10,000 × 6/12,
  // 7,000 − 5,000) = 2,000, and 5,000 − 2,000 = 3,000 is over. The IRA
  // records 2,307.69 + 2,000 = 4,307.69, the brokerage 3,000.
  it("engine/C4-decum-y0-split-job [ENG-05] a split year 0 on its job's checks: the retired months take the 2,000 the checks leave, 3,000 over", () => {
    cents(year0Split(30), { ira: 4_307.69, brokerage: 3_000 });
  });

  // A row with no job: a yearly 10,000 spread by month. The 3 months before
  // the plan carry 2,500, the 3 work months min(7,000, 10,000 × 6/12) −
  // 2,500 = 2,500, and the 6 retired months min(10,000 × 6/12,
  // 7,000 − 5,000) = 2,000 to the IRA and 5,000 − 2,000 = 3,000 over. In the
  // plan: IRA 4,500, brokerage 3,000; with the months before it, 10,000.
  it("engine/C4-decum-y0-jobless [ENG-05] a jobless row whose person's job ends in year 0 puts in 10,000 for the year: 4,500 to the IRA and 3,000 over in the plan", () => {
    const y = year0Split(null);
    cents(y, { ira: 4_500, brokerage: 3_000 });
    cents({ year: y.ira + y.brokerage + 2_500 }, { year: 10_000 });
  });
});

describe("answer key: Social Security above the need (decision D6)", () => {
  // Roth IRA 1,000,000 only (no RMD); Ann's Social Security 100,000 a year
  // (claimed), need 60,000. Taxable Social Security (Pub 915 Worksheet 1,
  // MFJ): provisional income 0.5 × 100,000 = 50,000; 0.5 × (50,000 −
  // 32,000) = 9,000 capped at 6,000, plus 0.85 × (50,000 − 44,000) = 5,100:
  // 11,100. Its tax at the flat 20%: 2,220. D6: spending is the need,
  // 60,000, and the rest, 100,000 − 60,000 − 2,220 = 37,780, is reinvested
  // in a taxable brokerage. Read in 2027 (year 1), clear of year 0's share.
  const benefits = (annualAmount: number) => ({
    annualExpenses: 60_000,
    decumulationAnnualExpenses: 60_000,
    socialSecurityEntries: [
      {
        personId: 1,
        personName: "Ann",
        birthYear: 1948,
        startAge: 70,
        annualAmount,
      },
      {
        personId: 2,
        personName: "Bo",
        birthYear: 1961,
        startAge: 70,
        annualAmount: 0,
      },
    ],
  });

  it("engine/D6 [ENG-25] Social Security past the need and its tax is reinvested, not spent", () => {
    const ys = years(benefits(100_000), [
      acct("Roth IRA", "ira", 1_000_000, 1, "taxFree"),
    ]);
    const [y0, y1] = [ys[0]!, retiredRow(ys, 2027)];
    cents(y1.spending, 60_000);
    cents(y1.reinvested.socialSecurity, 37_780);
    cents(y1.balanceByTaxType.afterTax - y0.balanceByTaxType.afterTax, 37_780);
  });

  // The same household with a Traditional IRA 1,000,000 instead, read in
  // year 0 (10/12 of the year). Ann's RMD, 1,000,000 ÷ 24.1 = 41,493.78
  // (Table II, Bo more than 10 years younger), covers the need first (D1).
  // Need 60,000 × 10/12 = 50,000; Social Security 100,000 × 10/12 =
  // 83,333.33, so its surplus is 33,333.33 and nothing else is drawn.
  // Taxable Social Security: provisional income 41,493.78 + 41,666.67 =
  // 83,160.45; 0.85 × (83,160.45 − 44,000) + 6,000 = 39,286.38. Tax at 20%,
  // each stream in cents: 8,298.76 on the RMD + 7,857.28 on Social Security
  // = 16,156.04, all paid by the surplus. The RMD's excess is all of it,
  // 41,493.78; the surplus left, 33,333.33 − 16,156.04 = 17,177.29, is
  // reinvested beside it: 58,671.07. Spending: 41,493.78 − 16,156.04 −
  // 58,671.07 + 83,333.33 = 50,000.
  it("engine/D6-RMD [RET-06] an RMD and Social Security past the need share one reinvestment", () => {
    const y0 = retiredRow(years(benefits(100_000), IRA()), 2026);
    cents(y0.rmdAmount, 41_493.78);
    cents(y0.taxCost, 16_156.04);
    cents(y0.rmdExcessAmount, 41_493.78);
    cents(y0.reinvested.rmd, 41_493.78);
    cents(y0.reinvested.socialSecurity, 17_177.29);
    cents(y0.spending, 50_000);
    cents(y0.balanceByTaxType.afterTax, 58_671.07);
  });

  // With RMD money set to be spent, the RMD's 41,493.78 is spent; Social
  // Security's 17,177.29 past the need is still reinvested (the setting
  // names RMD money only). Spending: 50,000 + 41,493.78 = 91,493.78.
  it("engine/D6-spend [RET-06] spent RMD money leaves Social Security's surplus reinvested", () => {
    const y0 = retiredRow(
      years(benefits(100_000), IRA(), { rmdExcessHandling: "spend" }),
      2026,
    );
    cents(y0.rmdExcessAmount, 41_493.78);
    cents(y0.reinvested.rmd, 0);
    cents(y0.reinvested.socialSecurity, 17_177.29);
    cents(y0.spending, 91_493.78);
    cents(y0.balanceByTaxType.afterTax, 17_177.29);
  });
});

describe("answer key: a brokerage too small for the conversion's tax (decision D4)", () => {
  // Bo (65, no RMD) holds a Traditional IRA 400,000, a Roth IRA 100,000
  // and a brokerage 5,000 (all basis, so selling it realizes no gain).
  // Invented brackets: 10% up to 500,000, 37% above; conversions on, to
  // the 10% bracket. Read in 2026, the first year that converts (D2's
  // share changes the draw, not this): the room to 500,000 is far more
  // than the brokerage's 5,000 can pay 10% on. D4: the tax comes from the
  // brokerage, never the Roth, and a short brokerage shrinks the
  // conversion to what it can pay: 5,000 ÷ 10% = 50,000 converted, all
  // 5,000 of brokerage spent. (Until v0.11.1's CV1 the whole conversion
  // was skipped when the brokerage couldn't pay all of its tax.)
  it("engine/D4 [RET-11] a short brokerage shrinks the conversion to the tax it can pay", () => {
    const y0 = retiredRow(
      years(
        {},
        [
          acct("Bo IRA", "ira", 400_000, 2),
          acct("Bo Roth IRA", "ira", 100_000, 2, "taxFree"),
          acct("Bo brokerage", "brokerage", 5_000, 2, "afterTax"),
        ],
        taxRates({
          taxBrackets: [
            { threshold: 0, baseWithholding: 0, rate: 0.1 },
            { threshold: 500_000, baseWithholding: 50_000, rate: 0.37 },
          ],
          enableRothConversions: true,
          rothConversionTarget: 0.1,
        }),
      ),
      2026,
    );
    cents(
      {
        converted: y0.rothConversionAmount,
        conversionTax: y0.rothConversionTaxCost,
        brokerage: y0.balanceByTaxType.afterTax,
      },
      { converted: 50_000, conversionTax: 5_000, brokerage: 0 },
    );
  });

  // Ann's Traditional IRA 1,000,000 and Roth IRA 100,000, a Retirement
  // brokerage at $0, need 12,000 a year (10,000 in year 0's 10/12), 10%
  // to 500,000 with no deduction, conversions to the 10% bracket. Her
  // RMD, 41,493.78, covers the need; past its 10% tax, 4,149.38, the
  // 27,344.40 left is reinvested before the conversion (RET-06), so it
  // pays the conversion's tax: 27,344.40 ÷ 10% = 273,444 converted (to the
  // cent its tax rounds to, 273,444.06), and the brokerage ends empty.
  it("engine/D4-RMD [RET-11] RMD money past the need pays the same year's conversion tax", () => {
    const y0 = retiredRow(
      years(
        { annualExpenses: 12_000, decumulationAnnualExpenses: 12_000 },
        [
          acct("Ann IRA", "ira", 1_000_000, 1),
          acct("Ann Roth IRA", "ira", 100_000, 1, "taxFree"),
          acct("Ann brokerage", "brokerage", 0, 1, "afterTax"),
        ],
        bands(500_000, {
          enableRothConversions: true,
          rothConversionTarget: 0.1,
        }),
      ),
      2026,
    );
    cents(
      {
        rmd: y0.rmdAmount,
        tax: y0.taxCost,
        converted: y0.rothConversionAmount,
        conversionTax: y0.rothConversionTaxCost,
        reinvested: y0.reinvested.rmd,
        brokerage: y0.balanceByTaxType.afterTax,
        spending: y0.spending,
      },
      {
        rmd: 41_493.78,
        tax: 4_149.38,
        converted: 273_444.06,
        conversionTax: 27_344.4,
        reinvested: 27_344.4,
        brokerage: 0,
        spending: 10_000,
      },
    );
  });

  // The same, with 50,000 already in the brokerage and IRMAA on top of the
  // budget. The conversion's tax passes the year's 27,344.40 of RMD money,
  // so none of that credit is left: the charge read from year 0's own MAGI
  // is never taken from the older money, and comes out of spending.
  it("engine/D4-RMD-irmaa [RET-06] a conversion's tax that used up the RMD credit leaves the own-year charge to spending", () => {
    const y0 = retiredRow(
      years(
        {
          annualExpenses: 12_000,
          decumulationAnnualExpenses: 12_000,
          irmaaOnTopOfBudget: true,
        },
        [
          acct("Ann IRA", "ira", 1_000_000, 1),
          acct("Ann Roth IRA", "ira", 100_000, 1, "taxFree"),
          acct("Ann brokerage", "brokerage", 50_000, 1, "afterTax"),
        ],
        bands(500_000, {
          enableRothConversions: true,
          rothConversionTarget: 0.1,
        }),
      ),
      2026,
    );
    expect(y0.irmaaPaid).toBeGreaterThan(0);
    expect(y0.rothConversionTaxCost).toBeGreaterThan(27_344.4);
    cents(y0.reinvested.rmd, 27_344.4);
    cents(y0.spending, 10_000 - y0.irmaaPaid!);
  });
});

describe("answer key: limits grown into 2027 (decision D12.2)", () => {
  // Ann (78, catch-up eligible) works until 2035 on 200,000 and saves all
  // of it, so each limit binds. The fixture's limits: 401(k) 23,500 plus
  // the 7,500 catch-up; IRA 7,000 plus 1,000; grown 3% a year. D12.2:
  // grow with the plan's rate, then round down as each limit's rule says:
  // 401(k) 23,500 × 1.03 = 24,205 → 24,000 (IRC § 402(g)(4), $500
  // multiples), catch-up 7,500 × 1.03 = 7,725 → 7,500 (§ 414(v)(2)(C),
  // $500): 31,500. IRA 7,000 × 1.03 = 7,210 → 7,000 (§ 219(b)(5)(C)(i),
  // $500), catch-up 1,000 × 1.03 = 1,030 → 1,000 (§ 219(b)(5)(C)(iii),
  // $100): 8,000. Today each grows unrounded: 31,930 and 8,240. (The
  // HSA is left out: its 1,000 catch-up is fixed by § 223(b)(3)(B), and
  // D12.2's "grow the catch-ups" doesn't say whether that one grows.)
  xfail({
    id: "engine/D12.2 [LIM-27]",
    todo: D12_2,
    run: () => {
      const h = household([acct("Ann 401k", "401k", 100_000, 1)], {
        ...WORKING,
        currentSalary: 200_000,
        limitGrowthRate: 0.03,
      });
      const ys = calculateProjection({
        ...h,
        accumulationDefaults: {
          ...h.accumulationDefaults,
          contributionRate: 1,
        },
      }).projectionByYear;
      const limit = (category: string) =>
        workingRow(ys, 2027).slots.find((s) => s.category === category)!
          .irsLimit;
      return { k401: limit("401k"), ira: limit("ira") };
    },
    expected: { k401: 31_500, ira: 8_000 },
    today: { k401: 31_930, ira: 8_240 },
  });
});

describe("answer key: Social Security's first year (decision D12.3)", () => {
  // Bo, born July 1961, claims 24,000 a year at 67: July 2028. D12.3:
  // paid from the claim month, so 2028 gets July–December, 24,000 × 6/12
  // = 12,000, and 2029 the whole 24,000 (no inflation).
  it("engine/D12.3 [RET-32] Bo claims at 67 in July 2028: 12,000, then 24,000", () => {
    const ys = years(
      {
        socialSecurityEntries: [
          {
            personId: 1,
            personName: "Ann",
            birthYear: 1948,
            startAge: 70,
            annualAmount: 0,
          },
          {
            personId: 2,
            personName: "Bo",
            birthYear: 1961,
            startAge: 67,
            annualAmount: 24_000,
          },
        ],
        people: [
          { personId: 1, birthYear: 1948, birthMonth: 1 },
          { personId: 2, birthYear: 1961, birthMonth: 7 },
        ],
      },
      [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree")],
    );
    const paid = {
      ss2028: retiredRow(ys, 2028).ssIncome,
      ss2029: retiredRow(ys, 2029).ssIncome,
    };
    cents(paid, { ss2028: 12_000, ss2029: 24_000 });
  });
});

describe("answer key: a goal draw's tax (decision D12.8)", () => {
  // Ann works until 2035; a Portfolio brokerage of 100,000 with basis
  // 50,000 (half of any sale is gain) funds a 10,000 goal in 2027, gains
  // at the fixture's flat 15%. D12.8: the draw is grossed up from the same
  // brokerage so the goal gets its 10,000 after tax: 10,000 ÷ (1 − 0.5 ×
  // 0.15) = 10,810.81, its tax 10,810.81 × 0.5 × 0.15 = 810.81, and the
  // brokerage ends 2027 at 89,189.19. Today it draws 10,000, reports 750
  // of tax and pays none of it.
  xfail({
    id: "engine/D12.8 [ENG-14]",
    todo: D12_8,
    run: () => {
      const brokerage = {
        ...acct("Ann brokerage", "brokerage", 100_000, 1, "afterTax"),
        parentCategory: "Portfolio",
        startingBasis: 50_000,
      };
      const y = workingRow(
        years(
          {
            ...WORKING,
            brokerageGoals: [
              {
                id: 1,
                name: "Car",
                targetAmount: 10_000,
                targetYear: 2027,
                priority: 1,
              },
            ],
          },
          [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree"), brokerage],
        ),
        2027,
      );
      return {
        brokerage: y.balanceByTaxType.afterTax,
        taxCost: y.brokerageGoalWithdrawals[0]!.taxCost,
      };
    },
    expected: { brokerage: 89_189.19, taxCost: 810.81 },
    today: { brokerage: 90_000, taxCost: 750 },
  });
});

describe("answer key: a planned brokerage withdrawal", () => {
  // The owner's rule: a planned withdrawal leaves the Portfolio brokerage
  // that year with its gain's tax, as a goal draw does. The brokerage above
  // gives 10,000: half is basis (5,000), half gain (5,000), its tax 5,000 ×
  // 0.15 = 750, and the brokerage ends 2027 at 90,000 with basis 45,000.
  it("engine/BW1 [ENG-14] a planned withdrawal leaves the brokerage with its gain's tax", () => {
    const brokerage = {
      ...acct("Ann brokerage", "brokerage", 100_000, 1, "afterTax"),
      parentCategory: "Portfolio",
      startingBasis: 50_000,
    };
    const y = workingRow(
      years(
        {
          ...WORKING,
          brokerageWithdrawals: [{ id: "roof", year: 2027, amount: 10_000 }],
        },
        [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree"), brokerage],
      ),
      2027,
    );
    const drawn = y.brokerageWithdrawals![0]!;
    cents(
      {
        brokerage: y.balanceByTaxType.afterTax,
        basis: y.balanceByTaxType.afterTaxBasis,
        amount: drawn.amount,
        gain: drawn.gainsPortion,
        taxCost: drawn.taxCost,
      },
      {
        brokerage: 90_000,
        basis: 45_000,
        amount: 10_000,
        gain: 5_000,
        taxCost: 750,
      },
    );
  });
});

describe("answer key: the standard deduction grown into 2027 (decision D12.9)", () => {
  // A 2026 standard deduction of 32,200 (MFJ, the 2026 tax data), grown
  // at 3% inflation (no 65+ add-on in this fixture). D12.9: grow year by
  // year from the latest published year with the figure's IRS rounding:
  // 32,200 × 1.03 = 33,166, an increase of 966 rounded down to a multiple
  // of $50 (IRC § 63(c)(4)): 33,150. Today it grows unrounded, 33,166.
  xfail({
    id: "engine/D12.9 [TAX-23]",
    todo: D12_9,
    run: () =>
      retiredRow(
        years(
          { inflationRate: 0.03 },
          [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree")],
          taxRates({ standardDeduction: 32_200, taxDataYear: 2026 }),
        ),
        2027,
      ).standardDeduction ?? NaN,
    expected: 33_150,
    today: 33_166,
  });
});

describe("answer key: the salary cap in today's dollars (decision D12.10)", () => {
  // Ann earns 100,000, raised 5% a year (none in year 0, which D12.10
  // also decides and today already does), capped at 105,000 in today's
  // dollars; inflation 3%. D12.10: the cap is a ceiling in today's
  // dollars, so it grows one year of inflation a year from year 0
  // (D12.11's index). 2028: 100,000 × 1.05² = 110,250 under the cap's
  // 105,000 × 1.03² = 111,394.50; 2029: 115,762.50 over the cap's
  // 105,000 × 1.03³ = 114,736.34. Today the cap is nominal: 105,000 from
  // 2027 on.
  xfail({
    id: "engine/D12.10 [ENG-08]",
    todo: D12_10,
    tolerance: 0.01,
    run: () => {
      const ys = years(
        {
          ...WORKING,
          salaryGrowthRate: 0.05,
          salaryCap: 105_000,
          inflationRate: 0.03,
        },
        [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree")],
      );
      return {
        s2028: workingRow(ys, 2028).projectedSalary,
        s2029: workingRow(ys, 2029).projectedSalary,
      };
    },
    expected: { s2028: 110_250, s2029: 114_736.34 },
    today: { s2028: 105_000, s2029: 105_000 },
  });
});

describe("answer key: a tax multiplier above 1 (decision D12.16)", () => {
  // Bo's Traditional IRA (65, no RMD) funds a 40,000 need; invented
  // brackets, one 37% rate on every dollar; tax multiplier 1.4 (a stand-in
  // for state tax). D12.16: the multiplier scales income tax, 37% × 1.4 =
  // 51.8%, and the gross-up handles it: 40,000 ÷ (1 − 0.518) = 82,987.55
  // drawn, 42,987.55 of tax. Today the effective rate is capped at 50%
  // (`MAX_EFFECTIVE_TAX_RATE`): 80,000 drawn, 40,000 of tax.
  xfail({
    id: "engine/D12.16 [TAX-13]",
    todo: D12_16,
    run: () => {
      const y1 = retiredRow(
        years(
          {},
          [acct("Bo IRA", "ira", 1_000_000, 2)],
          taxRates({
            taxBrackets: [{ threshold: 0, baseWithholding: 0, rate: 0.37 }],
            taxMultiplier: 1.4,
          }),
        ),
        2027,
      );
      return { draw: y1.totalWithdrawal, tax: y1.taxCost };
    },
    expected: { draw: 82_987.55, tax: 42_987.55 },
    today: { draw: 80_000, tax: 40_000 },
  });
});

describe("answer key: a lump sum in a retirement year (decision D12.18)", () => {
  // Roth IRA 1,000,000 only (no RMD, no tax), need 40,000; a 30,000 lump
  // sum (no tax type: not taxable, D12.18's default) arrives in 2027 for
  // the brokerage. D12.18: an inflow covers the year's need first, so the
  // Roth draws only 40,000 − 30,000 = 10,000, and nothing is left to
  // reinvest. Today the lump sum is deposited (the brokerage ends 2027 at
  // 30,000) and the Roth still draws the whole 40,000. (D12.18's outflow
  // half has no input yet: a lump sum's amount is positive.)
  xfail({
    id: "engine/D12.18 [ENG-13]",
    todo: D12_18,
    run: () => {
      const y1 = retiredRow(
        years(
          {
            decumulationOverrides: [
              {
                year: 2027,
                lumpSums: [{ amount: 30_000, targetAccount: "brokerage" }],
              },
            ],
          },
          [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree")],
        ),
        2027,
      );
      return {
        draw: y1.totalWithdrawal,
        brokerage: y1.balanceByTaxType.afterTax,
      };
    },
    expected: { draw: 10_000, brokerage: 0 },
    today: { draw: 40_000, brokerage: 30_000 },
  });
});
