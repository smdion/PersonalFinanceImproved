/**
 * A later retirement year that earners leave partway through (UD-02): each one's last day at work
 * and work months (jobYears), and the part-year entry each contribution row takes for that year
 * (withWorkMonths). Figures are worked by hand.
 */
import { describe, expect, it } from "vitest";
import { type EndedJobComp, jobYears } from "@/lib/pure/household/work-months";
import { endedJobPay } from "@/lib/pure/paycheck/ended-job-pay";
import { withWorkMonths } from "@/lib/pure/contributions/cap-request";
import { capEffectiveContribs } from "@/lib/pure/contributions/cap-pass";
import type { AccountOwnership } from "@/lib/config/enum-values";

type Job = {
  id: number;
  personId: number;
  startDate: string;
  endDate: string | null;
  payPeriod: "biweekly" | "monthly";
  anchorPayDate: string | null;
};

const job = (over: Partial<Job> & Pick<Job, "id" | "personId">) => ({
  startDate: "2010-01-01",
  endDate: null,
  payPeriod: "monthly" as const,
  anchorPayDate: null,
  isSpeculative: false,
  bonusMonth: null,
  bonusDayOfMonth: null,
  ...over,
});

/** The plan as of 2026-03-01, retiring in 2027. */
const AS_OF = new Date(2026, 2, 1);
/** An ended job's year-0 wages priced from a Salary Profile entry (`endedJobPay`). */
const paidFrom =
  (comp: EndedJobComp) =>
  ({ startDate, endDate }: { startDate: string; endDate: string }) => {
    const terms = { ...comp.calendar, startDate, endDate };
    const { wages, bonusUndated } = endedJobPay(terms, comp);
    return { wages, bonusUndated, grossOnly: false };
  };
/** Every job's Salary Profile entry: 120,000 a year, paid monthly, no bonus. */
const salaryOf = paidFrom({
  salary: 120_000,
  bonusGross: 0,
  earnings: [],
  calendar: {
    payPeriod: "monthly" as const,
    anchorPayDate: null,
    bonusMonth: null,
    bonusDayOfMonth: null,
  },
});
const split = (jobs: ReturnType<typeof job>[], active = jobs) => {
  const years = jobYears(active, jobs, 2027, AS_OF, salaryOf);
  return { ...years, workMonths: years.splitMonths.retirementYearWorkMonths };
};

describe("jobYears: the retirement year's last days at work", () => {
  it("a job ending 2027-06-30 in the plan's retirement year: 6 work months", () => {
    const { splitYear, workMonths } = split([
      job({ id: 1, personId: 1, endDate: "2027-06-30" }),
    ]);
    expect(splitYear?.year).toBe(2027);
    expect(workMonths).toEqual({ 1: 6 });
  });

  it("a spouse ending earlier in the year has their own months", () => {
    const { workMonths } = split([
      job({ id: 1, personId: 1, endDate: "2027-06-30" }),
      job({ id: 2, personId: 2, endDate: "2027-03-15" }),
    ]);
    expect(workMonths).toEqual({ 1: 6, 2: 3 });
  });

  it("a spouse whose job ended the year before has no entry", () => {
    const { workMonths } = split([
      job({ id: 1, personId: 1, endDate: "2027-06-30" }),
      job({ id: 2, personId: 2, endDate: "2026-09-30" }),
    ]);
    expect(workMonths).toEqual({ 1: 6 });
  });

  it("a job change in the year: the person's last job's end counts (9 months, not 3)", () => {
    const first = job({ id: 1, personId: 1, endDate: "2027-03-31" });
    const next = job({
      id: 2,
      personId: 1,
      startDate: "2027-04-01",
      endDate: "2027-09-30",
    });
    expect(split([first, next], [first]).workMonths).toEqual({ 1: 9 });
  });

  it("a job started in year 0 on February 1 and followed by another: at work from February, 1 month before", () => {
    const first = job({
      id: 1,
      personId: 1,
      startDate: "2026-02-01",
      endDate: "2026-03-31",
    });
    const next = job({
      id: 2,
      personId: 1,
      startDate: "2026-04-01",
      endDate: "2027-09-30",
    });
    const { splitMonths } = split([first, next], [first]);
    expect(splitMonths.firstYearJobStarts).toEqual({ 1: 1 });
  });

  it("a working year 0 whose job started February 1 sends its start with no work months", () => {
    const { splitMonths } = split([
      job({ id: 1, personId: 1, startDate: "2026-02-01", endDate: null }),
    ]);
    expect(splitMonths).toEqual({ firstYearJobStarts: { 1: 1 } });
  });

  it("a first job starting and ending in a later retirement year counts from its start month: April–June, 3 months, and sends no year-0 start", () => {
    const { workMonths, splitMonths } = split([
      job({
        id: 1,
        personId: 1,
        startDate: "2027-04-01",
        endDate: "2027-06-30",
      }),
    ]);
    expect(workMonths).toEqual({ 1: 3 });
    expect(splitMonths.firstYearJobStarts).toBeUndefined();
  });

  it("a job held from before year 0 sends no start", () => {
    const { splitMonths } = split([
      job({ id: 1, personId: 1, endDate: "2027-06-30" }),
    ]);
    expect(splitMonths.firstYearJobStarts).toBeUndefined();
  });

  it("a job change to a job with no end: no entry", () => {
    const first = job({ id: 1, personId: 1, endDate: "2027-03-31" });
    const next = job({ id: 2, personId: 1, startDate: "2027-04-01" });
    expect(split([first, next], [first]).splitYear).toBeUndefined();
  });

  it("no end date: no entry, and the map is absent, not empty", () => {
    const years = split([job({ id: 1, personId: 1 })]);
    expect(years.splitYear).toBeUndefined();
    expect(years.workingYearsByPerson).toBeUndefined();
    expect(years.splitMonths).toEqual({});
  });

  it("a job ending in another year than the plan's retirement year: no entry", () => {
    const years = split([job({ id: 1, personId: 1, endDate: "2028-06-30" })]);
    expect(years.splitYear).toBeUndefined();
    expect(years.workingYearsByPerson).toEqual({
      1: { start: null, end: 2028 },
    });
  });

  // Year 0's work months are those inside its months left (UD-01): as of
  // March 7, March–June, 4; as of March 20 (March gone), April–June, 3; as
  // of January 10, January–June, 6. A first job starting May 1 and ending
  // August 31 works May–August, 4. Its rows keep their checks left (no
  // split-year entry). A first job starting February 1 sends its start, 1
  // month in, so the whole tax year counts February–March before the plan.
  it.each([
    ["2027-03-07", "2010-01-01", "2027-06-30", 4, undefined],
    ["2027-03-20", "2010-01-01", "2027-06-30", 3, undefined],
    ["2027-01-10", "2010-01-01", "2027-06-30", 6, undefined],
    ["2027-03-07", "2027-05-01", "2027-08-31", 4, { 1: 4 }],
    ["2027-03-07", "2027-02-01", "2027-08-31", 6, { 1: 1 }],
    ["2027-08-07", "2010-01-01", "2027-06-30", 0, undefined],
  ])(
    "a retirement year that is the as-of year (year 0), as of %s, a job %s to %s: %i work months",
    (asOf, startDate, endDate, months, starts) => {
      const jobs = [job({ id: 1, personId: 1, startDate, endDate })];
      const [y, m, d] = asOf.split("-").map(Number);
      const day = new Date(y!, m! - 1, d);
      const years = jobYears(jobs, jobs, 2027, day, salaryOf);
      expect(years.splitMonths).toEqual({
        retirementYearWorkMonths: { 1: months },
        ...(starts && { firstYearJobStarts: starts }),
      });
      expect(years.splitYear).toBeUndefined();
    },
  );
});

describe("jobYears: year 0's wages of a job that ended before the plan", () => {
  // As of April 1, 2026 (retiring 2026). A job at 120,000, paid monthly,
  // ended February 28: its checks of January and February, 120,000 × 2/12 =
  // 20,000. It is sent only for a person the projection follows no job of: a
  // current or a later job's own months before the plan already count at its
  // pay.
  const APRIL = new Date(2026, 3, 1);
  const ended = job({ id: 1, personId: 1, endDate: "2026-02-28" });
  const wagesBefore = (active: ReturnType<typeof job>[]) =>
    jobYears(active, [ended, ...active], 2026, APRIL, salaryOf).splitMonths
      .firstYearWagesBefore;

  it("no job followed: 20,000 before the plan", () => {
    expect(wagesBefore([])).toEqual({ 1: 20_000 });
  });

  // Biweekly from 2026-01-02: Jan 2, 16, 30, Feb 13, 27, 5 checks to its end,
  // 120,000 × 5/26 = 23,076.92; a 6,000 bonus dated Feb 1 (paid Feb 13) adds
  // to it: 29,076.92.
  it("biweekly with a bonus dated before its end: its 5 checks and the bonus, 29,076.92", () => {
    const payOf = paidFrom({
      salary: 120_000,
      bonusGross: 6_000,
      earnings: [],
      calendar: {
        payPeriod: "biweekly" as const,
        anchorPayDate: "2026-01-02",
        bonusMonth: 2,
        bonusDayOfMonth: 1,
      },
    });
    const sent = jobYears([], [ended], 2026, APRIL, payOf).splitMonths
      .firstYearWagesBefore;
    expect(sent).toEqual({ 1: 29_076.92 });
  });

  it("wages priced before pre-tax money: sent as priced, the job named", () => {
    const payOf = () => ({
      wages: 18_000,
      bonusUndated: false,
      grossOnly: true,
    });
    const years = jobYears([], [ended], 2026, APRIL, payOf);
    expect(years.splitMonths.firstYearWagesBefore).toEqual({ 1: 18_000 });
    expect(years.grossOnlyJobs.map((j) => j.id)).toEqual([1]);
  });

  it("a job change (a current job from March 1): none", () => {
    const next = job({ id: 2, personId: 1, startDate: "2026-03-01" });
    expect(wagesBefore([next])).toBeUndefined();
  });

  it("a later job starting September 1: none", () => {
    const later = job({ id: 2, personId: 1, startDate: "2026-09-01" });
    expect(wagesBefore([later])).toBeUndefined();
  });

  it("no salary for the ended job (no Salary Profile entry): none sent, the job named", () => {
    const years = jobYears([], [ended], 2026, APRIL, () => undefined);
    expect(years.splitMonths.firstYearWagesBefore).toBeUndefined();
    expect(years.unpricedJobs.map((j) => j.id)).toEqual([1]);
  });

  it("a salary for it: no job named", () => {
    expect(jobYears([], [ended], 2026, APRIL, salaryOf).unpricedJobs).toEqual(
      [],
    );
  });
});

const limits = { "401k_employee_limit": 20000, "401k_catchup_limit": 7000 };
const household = {
  people: [
    { id: 1, birthYear: 1980 },
    { id: 2, birthYear: 1980 },
  ],
  limits,
  filingStatus: "MFJ",
  taxYear: 2026,
};
const row = (
  id: number,
  personId: number | null,
  jobId: number | null,
  annual: number,
  ownership: AccountOwnership = "individual",
) => ({
  id,
  personId,
  jobId,
  performanceAccountId: null,
  accountType: ownership === "joint" ? "brokerage" : "401k",
  contributionMethod: "fixed_annual" as const,
  contributionValue: String(annual),
  taxTreatment: ownership === "joint" ? "after_tax" : "pre_tax",
  employerMatchType: null,
  employerMatchValue: null,
  employerMaxMatchPct: null,
  isPayrollDeducted: ownership !== "joint",
  ownership,
});

/** Each row's 2027 entry, the rows capped on 120,000 of pay a job. */
function entries(
  jobs: ReturnType<typeof job>[],
  rows: ReturnType<typeof row>[],
  allJobs = jobs,
) {
  const jobSalaries = jobs.map((j) => ({
    job: j,
    salary: 120_000,
    totalComp: 120_000,
  }));
  const capped = capEffectiveContribs(rows, {
    ...household,
    activeJobs: jobs,
    jobSalaries,
  });
  const { splitYear } = jobYears(jobs, allJobs, 2027, AS_OF, salaryOf);
  return capped.map((r) => withWorkMonths(r, splitYear).partYear?.[2027]);
}

describe("withWorkMonths: the split year's entry on each row", () => {
  it("biweekly checks to 2027-06-30: 12 of the year's 26 checks, 13,000 × 12/26 = 6,000", () => {
    // Paydays from Jan 14: Jan 14, 28 … Jun 3, 17; Jul 1 is after the last day.
    const jobs = [
      job({
        id: 1,
        personId: 1,
        endDate: "2027-06-30",
        payPeriod: "biweekly",
        anchorPayDate: "2027-01-14",
      }),
    ];
    const [entry] = entries(jobs, [row(1, 1, 1, 13_000)]);
    expect(entry?.share).toBeCloseTo(12 / 26, 10);
    expect(entry?.left).toBeCloseTo(6_000, 2);
  });

  it("an over-limit row front-loads: 9 months of 30,000 configured is 22,500, held to the 20,000 cap", () => {
    const jobs = [job({ id: 1, personId: 1, endDate: "2027-09-30" })];
    const [entry] = entries(jobs, [row(1, 1, 1, 30_000)]);
    expect(entry?.share).toBeCloseTo(9 / 12, 10);
    expect(entry?.left).toBeCloseTo(20_000, 2);
  });

  it("a spouse ending earlier: their row takes 3/12 of its checks, not the household's 6/12", () => {
    const jobs = [
      job({ id: 1, personId: 1, endDate: "2027-06-30" }),
      job({ id: 2, personId: 2, endDate: "2027-03-31" }),
    ];
    const [a, b] = entries(jobs, [row(1, 1, 1, 12_000), row(2, 2, 2, 12_000)]);
    expect(a?.share).toBeCloseTo(6 / 12, 10);
    expect(b?.share).toBeCloseTo(3 / 12, 10);
    expect(b?.left).toBeCloseTo(3_000, 2);
  });

  it("a job change: the first job's row counts its own monthly checks through the person's last day, 9 of 12", () => {
    // The projection follows the first job (to 2027-03-31); the next one runs to 2027-09-30.
    const first = job({ id: 1, personId: 1, endDate: "2027-03-31" });
    const next = job({
      id: 2,
      personId: 1,
      startDate: "2027-04-01",
      endDate: "2027-09-30",
    });
    const [entry] = entries([first], [row(1, 1, 1, 12_000)], [first, next]);
    expect(entry?.share).toBeCloseTo(9 / 12, 10);
    expect(entry?.left).toBeCloseTo(9_000, 2);
  });

  it("an earner at work with no last day in the year works none of it: share 0", () => {
    const jobs = [
      job({ id: 1, personId: 1, endDate: "2027-06-30" }),
      job({ id: 2, personId: 2 }),
    ];
    const [, b] = entries(jobs, [row(1, 1, 1, 12_000), row(2, 2, 2, 12_000)]);
    expect(b).toEqual({ share: 0, left: 0 });
  });

  it("a row with no job's schedule (a household joint row) has no entry: it runs on the year's months", () => {
    const jobs = [job({ id: 1, personId: 1, endDate: "2027-06-30" })];
    const joint = row(2, null, null, 6_000, "joint");
    const [, entry] = entries(jobs, [row(1, 1, 1, 12_000), joint]);
    expect(entry).toBeUndefined();
  });

  it("with no split year, a row is unchanged", () => {
    const r = row(1, 1, 1, 12_000);
    expect(withWorkMonths(r, undefined)).toBe(r);
  });
});
