/**
 * Which ended jobs Paycheck counts in the year: those whose last day is in the picked year, else
 * in the as-of year, as the Projection's year 0 counts them. A stand-in year, whose tables price
 * the paycheck when the as-of year's tax data isn't stored, never changes them. Invented
 * household only.
 */
import "./setup-mocks";
import { describe, it, expect, vi } from "vitest";
import { createTestCallerFor, seedJob, seedPerson } from "./setup";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({ paycheck: paycheckRouter });

/** As of March 2028: no 2028 tax data is stored, so the paycheck prices on 2027's. */
const NOW = new Date("2028-03-10T12:00:00");
const NO_TAX_YEAR =
  "The job at Old Co (ended 2020-05-22) has no tax data stored for the year picked, so Paycheck and Taxes don't count its pay this year. Add that year's tax data in Settings → Reference Data, or pick another year.";

/** The summary for Alex, whose job ended 2028-02-25, Sam, whose job ended 2027-11-30, and
 *  Riley, whose job ended 2020-05-22 (no 2020 tax data is stored). */
async function summary(picked?: number) {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const ctx = await createTestCaller();
  try {
    const ended = [
      ["Alex", "This Year Co", "2028-01-07", "2028-02-25"],
      ["Sam", "Last Year Co", "2027-01-08", "2027-11-30"],
      ["Riley", "Old Co", "2020-01-10", "2020-05-22"],
    ] as const;
    for (const [name, employerName, anchorPayDate, endDate] of ended)
      seedJob(ctx.db, await seedPerson(ctx.db, name, "1980-03-03"), {
        employerName,
        annualSalary: "52000",
        payWeek: "even",
        anchorPayDate,
        startDate: "2015-01-01",
        endDate,
      });
    return await ctx.caller.paycheck.computeSummary(
      picked === undefined ? undefined : { taxYearOverride: picked },
    );
  } finally {
    ctx.cleanup();
    vi.useRealTimers();
  }
}

const counted = (s: Awaited<ReturnType<typeof summary>>) =>
  s.people.map((p) => p.earnings !== null);

describe("paycheck: the ended jobs a year counts", () => {
  // Biweekly from 2028-01-07: Jan 7, 21, Feb 4, 18, 4 checks; 52,000 × 4/26 = 8,000.
  it("a stand-in tax year: the job ended in the as-of year counts, last year's doesn't", async () => {
    const s = await summary();
    expect(s.taxYear).toBe(2027);
    expect(counted(s)).toEqual([true, false, false]);
    expect(s.householdIncome!.salary).toBeCloseTo(8_000, 2);
  });

  it("a picked year: that year's ended job counts", async () => {
    const s = await summary(2027);
    expect(counted(s)).toEqual([false, true, false]);
  });

  it("a picked year with no tax data: its ended job is named, its pay not counted", async () => {
    const s = await summary(2020);
    expect(counted(s)).toEqual([false, false, false]);
    expect(s.unknownTypeNotes).toContain(NO_TAX_YEAR);
  });
});

/** The year's salary for Casey, who changed jobs on 2027-03-01 (as of 2027-03-10, 2027's tax
 *  data stored) and left another job on 2026-06-30, with or without 2026 picked. */
async function changedJobs(picked?: number) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-10T12:00:00") });
  const ctx = await createTestCaller();
  try {
    const casey = await seedPerson(ctx.db, "Casey", "1980-03-03");
    const job = { annualSalary: "52000", payWeek: "even" } as const;
    seedJob(ctx.db, casey, {
      ...job,
      employerName: "Older Co",
      anchorPayDate: "2026-01-09",
      startDate: "2015-01-01",
      endDate: "2026-06-30",
    });
    seedJob(ctx.db, casey, {
      ...job,
      employerName: "Mid Co",
      anchorPayDate: "2027-01-08",
      startDate: "2026-07-01",
      endDate: "2027-02-26",
    });
    seedJob(ctx.db, casey, {
      ...job,
      employerName: "New Co",
      anchorPayDate: "2027-03-05",
      startDate: "2027-03-01",
    });
    const s = await ctx.caller.paycheck.computeSummary(
      picked === undefined ? undefined : { taxYearOverride: picked },
    );
    return s.householdIncome!.salary;
  } finally {
    ctx.cleanup();
    vi.useRealTimers();
  }
}

describe("paycheck: a current job's year with a year picked", () => {
  it("counts the as-of year's ended job beside the current job's checks, never the picked year's", async () => {
    const asOfYear = await changedJobs();
    // Mid Co's 4 checks (Jan 8, 22, Feb 5, 19), 8,000, are in it.
    expect(asOfYear).toBeGreaterThan(8_000);
    expect(await changedJobs(2026)).toBeCloseTo(asOfYear, 2);
  });
});
