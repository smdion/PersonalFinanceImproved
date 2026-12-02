/**
 * Answer key, LM3Y (owner "LM3 year 0"; E2 ruling 2026-11-28 and its
 * follow-up): year 0 follows each job's pay dates. A row's share is its
 * job's checks left after the plan's as-of day over its checks this year;
 * a check dated on or before the as-of day is paid. An IRS-limited row's
 * money left is capped − configured × paid ÷ total (the late-year rule, by
 * checks). Every case is tax year 2026, as of the 2026-03-01 snapshot
 * unless it says otherwise, and pins Paycheck's own count beside the hand
 * count. The months' share as of Mar 1 is 10/12 (today's figure).
 */
import "../../../helpers/setup-mocks";
import { describe, expect, it } from "vitest";
import { cents } from "../../../fixtures/answer-key";
import { capEffectiveContribs } from "@/lib/pure/contributions/cap-pass";
import { withLeftThisYear } from "@/lib/pure/contributions/cap-request";
import {
  partYearCut,
  partYearMatchShares,
} from "@/lib/pure/engine/contribution-projection";
import { jobChecksThisYear } from "@/lib/pure/paycheck/job-last-check";
import { checksPaidYtd } from "@/lib/pure/paycheck/pay-periods-in-year";
import { jobScheduleDates } from "@/lib/pure/paycheck/paycheck-input";
import { getPeriodsPerYear } from "@/lib/config/pay-periods";
import { payCalendarDay } from "@/lib/utils/date";
import { calculateProjection } from "@/lib/pure/engine";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import { BO_401K, twoEarners } from "../../../pure/fixtures/two-earners";

type PayPeriod = "weekly" | "biweekly" | "semimonthly" | "monthly";
const MAR_1 = new Date(2026, 2, 1);
const MONTHS = 10 / 12;
const limits = {
  "401k_employee_limit": 23500,
  "401k_catchup_limit": 7500,
  "401k_super_catchup_limit": 11250,
  hsa_individual_limit: 4400,
  hsa_catchup_limit: 1000,
};

const jobOf = (
  payPeriod: PayPeriod,
  anchorPayDate: string | null,
  startDate = "2015-01-01",
) => ({
  id: 1,
  personId: 1,
  payPeriod,
  startDate,
  endDate: null as string | null,
  isSpeculative: false,
  anchorPayDate,
  bonusMonth: null,
  bonusDayOfMonth: null,
});
type Job = ReturnType<typeof jobOf>;

const rowOf = (over: Record<string, unknown> = {}) => ({
  id: 1,
  personId: 1 as number | null,
  jobId: 1 as number | null,
  performanceAccountId: null,
  accountType: "401k",
  contributionMethod: "fixed_annual" as const,
  contributionValue: "6000",
  taxTreatment: "pre_tax",
  employerMatchType: null,
  employerMatchValue: null,
  employerMaxMatchPct: null,
  isPayrollDeducted: true,
  ownership: "individual" as const,
  ...over,
});
type Row = ReturnType<typeof rowOf>;

/** The cap pass's year 0 for one job and its rows, as of `asOf`. */
function yearZeroOf(job: Job, rows: Row[], asOf = MAR_1) {
  const household = {
    people: [{ id: 1, birthYear: 1990 }],
    limits,
    filingStatus: "Single",
    taxYear: 2026,
    asOf,
  };
  const pay = { job, salary: 120000, bonusGross: 0, totalComp: 120000 };
  const ctx = { ...household, activeJobs: [job], jobSalaries: [pay] };
  return withLeftThisYear(
    capEffectiveContribs(rows, ctx),
    household,
    [job],
    [pay],
  );
}

/** Paycheck's own count: the job's checks this year and those paid by `asOf`. */
function paycheckCount(job: Job, asOf = MAR_1) {
  const day = payCalendarDay(asOf);
  const periods = getPeriodsPerYear(job.payPeriod);
  const dates = jobScheduleDates(job);
  const { total } = jobChecksThisYear(
    { asOfDate: day, payPeriod: job.payPeriod, ...dates },
    periods,
  );
  const paid = checksPaidYtd(
    day,
    job.payPeriod,
    dates.anchorPayDate,
    periods,
    dates.startDate,
  );
  return { total, paid };
}

/** One 6,000-a-year 401(k) row's share and money left, beside Paycheck's count. */
function shareCase(job: Job, asOf = MAR_1) {
  const [row] = yearZeroOf(job, [rowOf()], asOf);
  return {
    ...paycheckCount(job, asOf),
    share: row!.partYear?.[2026]?.share ?? Number.NaN,
    left: row!.partYear?.[2026]?.left ?? Number.NaN,
  };
}

describe("answer key: LM3Y, year 0 by each job's checks left", () => {
  it("limits/LM3Y-weekly [ENG-05] Fridays from Jan 2: 52 checks, 9 paid by Mar 1, 43/52 (by months 10/12: 5,000)", () => {
    // Jan 2, 9, 16, 23, 30, Feb 6, 13, 20, 27: 9 paid; 6,000 × 43/52 = 4,961.54.
    cents(shareCase(jobOf("weekly", "2026-01-02")), {
      total: 52,
      paid: 9,
      share: 43 / 52,
      left: 4961.54,
    });
    cents(6000 * MONTHS, 5000);
  });

  it("limits/LM3Y-biweekly-jan2 [ENG-05] every other Friday from Jan 2: 26 checks, 5 paid, 21/26", () => {
    // Jan 2, 16, 30, Feb 13, 27: 5 paid; 6,000 × 21/26 = 4,846.15.
    cents(shareCase(jobOf("biweekly", "2026-01-02")), {
      total: 26,
      paid: 5,
      share: 21 / 26,
      left: 4846.15,
    });
  });

  it("limits/LM3Y-biweekly-long-start [ENG-05] anchored 2010-01-01 (the Jan 9 cadence): 4 paid, 22/26", () => {
    // Every 14 days from Jan 1, 2010 lands on Jan 9, 2026: Jan 9, 23, Feb 6, 20 are paid.
    cents(shareCase(jobOf("biweekly", "2010-01-01", "2010-01-01")), {
      total: 26,
      paid: 4,
      share: 22 / 26,
      left: 5076.92,
    });
  });

  it("limits/LM3Y-payday-on-as-of [ENG-05] as of Feb 27, a payday: that check is paid, 21/26", () => {
    cents(shareCase(jobOf("biweekly", "2026-01-02"), new Date(2026, 1, 27)), {
      total: 26,
      paid: 5,
      share: 21 / 26,
      left: 4846.15,
    });
  });

  it("limits/LM3Y-biweekly-27 [ENG-05] anchored Thursday Jan 1: 27 paydays, but the 27th adds no money, so 26 checks, 5 paid, 21/26", () => {
    // Jan 1, 15, 29, Feb 12, 26 are paid; Dec 31 is the 27th payday. A
    // 27th payday never adds money (owner, Q-LM3Y-27): the share counts the
    // 26 checks that carry it. 6,000 × 21/26 = 4,846.15.
    cents(shareCase(jobOf("biweekly", "2026-01-01")), {
      total: 26,
      paid: 5,
      share: 21 / 26,
      left: 4846.15,
    });
  });

  it("limits/LM3Y-semimonthly [ENG-05] the 1st and the 15th: 24 checks, 5 paid, 19/24", () => {
    // Jan 1, 15, Feb 1, 15, Mar 1: 5 paid; 6,000 × 19/24 = 4,750.
    cents(shareCase(jobOf("semimonthly", null)), {
      total: 24,
      paid: 5,
      share: 19 / 24,
      left: 4750,
    });
  });

  it("limits/LM3Y-held-all-year [ENG-05] monthly on the 1st, a 500 HSA check: 8 paid by Aug 14, 400 of the limit left", () => {
    // 12 checks of 500 = 6,000 configured, capped at the 4,400 self-only
    // limit. As of Aug 14, 8 checks are paid: 4,400 − 6,000 × 8/12 = 400.
    const job = jobOf("monthly", null, "2020-01-01");
    const hsa = rowOf({
      accountType: "hsa",
      contributionMethod: "fixed_per_period",
      contributionValue: "500",
      taxTreatment: "hsa",
      hsaCoverageType: "self_only",
    });
    const [row] = yearZeroOf(job, [hsa], new Date(2026, 7, 14));
    cents(
      {
        ...paycheckCount(job, new Date(2026, 7, 14)),
        share: row!.partYear?.[2026]?.share ?? Number.NaN,
        left: row!.partYear?.[2026]?.left ?? Number.NaN,
      },
      { total: 12, paid: 8, share: 4 / 12, left: 400 },
    );
  });

  it("limits/LM3Y-over-limit-full-year [ENG-05] configured 30,000 over the 23,500 limit: 17,730.77 left on Mar 1, 0 on Nov 1", () => {
    // 23,500 − 30,000 × 5/26 = 17,730.77. By Nov 1 22 checks are paid:
    // 30,000 × 22/26 = 25,384.62, past the limit, so 0 is left.
    const job = jobOf("biweekly", "2026-01-02");
    const over = [rowOf({ contributionValue: "30000" })];
    const left = (asOf: Date) =>
      yearZeroOf(job, over, asOf)[0]!.partYear?.[2026]?.left;
    cents(
      {
        mar1: left(MAR_1) ?? Number.NaN,
        nov1: left(new Date(2026, 10, 1)) ?? Number.NaN,
        paidNov1: paycheckCount(job, new Date(2026, 10, 1)).paid,
      },
      { mar1: 17730.77, nov1: 0, paidNov1: 22 },
    );
  });

  it("limits/LM3Y-over-limit-part-year [ENG-05] a job from July 3 paying 2,000 a check: 13 checks this year, 7 paid by Oct 1, 9,500 left", () => {
    // Jul 3 … Dec 18: 13 checks of 2,000 = 26,000, capped at 23,500. By
    // Oct 1 Jul 3 … Sep 25 are paid: 7 × 2,000 = 14,000, so 9,500 is left.
    const job = jobOf("biweekly", "2026-07-03", "2026-07-01");
    const perCheck = rowOf({
      contributionMethod: "fixed_per_period",
      contributionValue: "2000",
    });
    const asOf = new Date(2026, 9, 1);
    const [row] = yearZeroOf(job, [perCheck], asOf);
    cents(
      {
        ...paycheckCount(job, asOf),
        left: row!.partYear?.[2026]?.left ?? Number.NaN,
      },
      { total: 13, paid: 7, left: 9500 },
    );
  });

  // Decision C4: year 0's money over the limit is this year's configured
  // money on the checks left less what they hold.
  it("limits/LM3Y-over [ENG-12] over the limit in year 0: 6,500 on Mar 1, 4,615.38 on Nov 1, 2,500 for the July job", () => {
    // 30,000 × 21/26 = 24,230.77 still to come less 17,730.77 left = 6,500;
    // Nov 1: 30,000 × 4/26 = 4,615.38, none left. The July job: 6 checks of
    // 2,000 = 12,000 to come less 9,500 left = 2,500.
    const job = jobOf("biweekly", "2026-01-02");
    const over = [rowOf({ contributionValue: "30000" })];
    const overOn = (asOf: Date) =>
      yearZeroOf(job, over, asOf)[0]!.partYear?.[2026]?.over;
    const july = yearZeroOf(
      jobOf("biweekly", "2026-07-03", "2026-07-01"),
      [
        rowOf({
          contributionMethod: "fixed_per_period",
          contributionValue: "2000",
        }),
      ],
      new Date(2026, 9, 1),
    )[0]!.partYear?.[2026]?.over;
    cents(
      {
        mar1: overOn(MAR_1) ?? Number.NaN,
        nov1: overOn(new Date(2026, 10, 1)) ?? Number.NaN,
        july: july ?? Number.NaN,
      },
      { mar1: 6500, nov1: 4615.38, july: 2500 },
    );
  });

  it("limits/LM3Y-over-job-ends [ENG-12] a 36,000-a-year row on a job ending Jun 30: 13 checks this year, 18,000, under the limit, so nothing over", () => {
    // Biweekly from Jan 2: Jan 2 … Jun 26 is 13 checks of 1,384.62 =
    // 18,000 this year, under 23,500. Configured 36,000 for a whole year is
    // over, but this year's checks are not.
    const job = { ...jobOf("biweekly", "2026-01-02"), endDate: "2026-06-30" };
    const [row] = yearZeroOf(job, [
      rowOf({
        contributionMethod: "fixed_per_period",
        contributionValue: "1384.62",
      }),
    ]);
    cents(row!.partYear?.[2026]?.over ?? Number.NaN, 0);
  });

  it("limits/LM3Y-person-row [ENG-05] a row with no job of its own takes its person's job's checks: 21/26", () => {
    const [row] = yearZeroOf(jobOf("biweekly", "2026-01-02"), [
      rowOf({ jobId: null }),
    ]);
    cents(row!.partYear?.[2026]?.share ?? Number.NaN, 21 / 26);
  });

  it("limits/LM3Y-uncapped-scheduled-row [ENG-05] a brokerage row on a job's schedule: one share, 21/26, for its contribution and its match", () => {
    // No IRS limit, so no money left is set: year 0 is 6,000 × 21/26 =
    // 4,846.15 (by months 5,000), and its match takes the same share.
    const [row] = yearZeroOf(jobOf("biweekly", "2026-01-02"), [
      rowOf({ accountType: "brokerage", taxTreatment: "after_tax" }),
    ]);
    const spec = {
      baseAnnual: 6000,
      category: "brokerage" as const,
      employerShare: 1,
      partYear: row!.partYear,
    };
    const match = partYearMatchShares([spec], MONTHS, 2026);
    expect(row!.partYear?.[2026]?.left).toBeUndefined();
    cents(
      {
        contribution:
          6000 * MONTHS -
          partYearCut(spec, MONTHS, {
            year: 2026,
            before: 1 - MONTHS,
          }),
        matchShare: match.share(spec),
      },
      { contribution: 4846.15, matchShare: 21 / 26 },
    );
  });

  it("limits/LM3Y-joint-row [ENG-05] a household joint row has no job's schedule: it stays by months", () => {
    const [row] = yearZeroOf(jobOf("biweekly", "2026-01-02"), [
      rowOf({ jobId: null, personId: null, ownership: "joint" }),
    ]);
    expect(row!.partYear).toBeUndefined();
  });

  it("limits/LM3Y-match-year-one [ENG-05] after year 0 every spec's match share is the whole year's", () => {
    const spec = {
      category: "401k" as const,
      employerShare: 1,
      partYear: { 2026: { share: 21 / 26, left: 4846.15 } },
    };
    const later = partYearMatchShares([spec], 1, 2027);
    cents(
      { share: later.share(spec), factor: later.factor("401k") },
      { share: 1, factor: 1 },
    );
  });
});

describe("answer key: LM3Y, the engine's year-0 match", () => {
  // Bo's 401(k) takes a 4,000 base-year match; the plan is as of Mar 7, 10
  // months left (by months 4,000 × 10/12 = 3,333.33). His job pays every
  // other Friday from Jan 2: 5 checks paid by Mar 7, 21/26 left.
  const zeros = { "401k": 0, "403b": 0, hsa: 0, ira: 0, brokerage: 0 };
  const boSpec = (over: Partial<ContributionSpec> = {}) => ({
    category: "401k" as const,
    name: "Bo",
    method: "percent_of_salary" as const,
    value: 0.05,
    salaryFraction: 0.4,
    baseAnnual: 3000,
    personId: 2,
    employerShare: 1,
    personPayShare: 1,
    contributionAccountId: 1,
    account: BO_401K,
    ...over,
  });
  const SCHEDULED = { partYear: { 2026: { share: 21 / 26 } } };

  /** Year 0's employer money, on the paycheck's amounts or on each person's pay. */
  function yearZeroMatch(
    path: "paycheck" | "per-person",
    specs: Partial<ContributionSpec>[],
  ) {
    const input = twoEarners(
      {
        baseYearEmployerMatch: { ...zeros, "401k": 4000 },
        ...(path === "paycheck"
          ? { baseYearContributions: { ...zeros, "401k": 3000 } }
          : {}),
      },
      specs,
    );
    const y = calculateProjection(input).projectionByYear[0]!;
    return "totalEmployer" in y ? y.totalEmployer : Number.NaN;
  }

  it.each(["paycheck", "per-person"] as const)(
    "limits/LM3Y-engine-match [ENG-05] a scheduled spec's match takes its checks' share, 4,000 × 21/26 = 3,230.77, not 3,333.33 (%s)",
    (path) => {
      cents(yearZeroMatch(path, [boSpec(SCHEDULED)]), 3230.77);
    },
  );

  it.each(["paycheck", "per-person"] as const)(
    "limits/LM3Y-engine-match-mixed [ENG-05] half the match on a scheduled spec, half on one with no schedule: 1,615.38 + 1,666.67 = 3,282.05 (%s)",
    (path) => {
      const match = yearZeroMatch(path, [
        boSpec({ ...SCHEDULED, employerShare: 0.5 }),
        boSpec({ name: "Bo 2", employerShare: 0.5, contributionAccountId: 2 }),
      ]);
      cents(match, 3282.05);
    },
  );
});
