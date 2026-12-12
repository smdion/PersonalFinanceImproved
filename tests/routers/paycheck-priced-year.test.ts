/**
 * Ages and the law's dates follow the year being priced, not the tax tables' year: as of a year
 * whose tax data isn't stored, Paycheck, Taxes and net pay per check price on an earlier year's
 * tables, yet a person turning 50, 55 or 65 this year has that age's room, and the senior
 * deduction ends with its law's last year. Invented household only.
 */
import "./setup-mocks";
import { describe, it, expect, vi } from "vitest";
import {
  createTestCallerFor,
  seedAppSetting,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import { paycheckRouter } from "@/server/routers/paycheck";
import { computeJobNetPayPerCheck } from "@/server/services/paycheck/job-net-pay";

const createTestCaller = createTestCallerFor({ paycheck: paycheckRouter });

/** No 2028 or 2029 tax data is stored: both price on 2027's tables. */
const IN_2028 = "2028-03-10T12:00:00";
const IN_2029 = "2029-03-10T12:00:00";

/** As of `now`, Alex (born `dateOfBirth`) earns 104,000 and asks 20,000 of a payroll HSA, more
 *  than any age's limit: the summary and the job's net pay per check. */
async function priced(now: string, dateOfBirth: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  const ctx = await createTestCaller();
  try {
    const personId = await seedPerson(ctx.db, "Alex", dateOfBirth);
    const jobId = seedJob(ctx.db, personId, {
      employerName: "Example Co",
      annualSalary: "104000",
      payWeek: "even",
      anchorPayDate: "2015-01-09",
      startDate: "2015-01-01",
    });
    const hsa = seedContributionAccount(ctx.db, {
      personId,
      jobId,
      accountType: "hsa",
      parentCategory: "Retirement",
      taxTreatment: "hsa",
      hsaCoverageType: "self_only",
      isPayrollDeducted: true,
    });
    const profileId = seedContributionProfile(ctx.db, {
      name: "Over the HSA limit",
      contributionActiveFields: {
        contributionAccounts: {
          [String(hsa)]: {
            contributionValue: "20000",
            contributionMethod: "fixed_annual",
          },
        },
        deductions: {},
      },
    });
    ctx.sqlite
      .prepare("DELETE FROM app_settings WHERE key = ?")
      .run(SK_ACTIVE_CONTRIB_PROFILE_ID);
    seedAppSetting(ctx.db, SK_ACTIVE_CONTRIB_PROFILE_ID, profileId);
    const s = await ctx.caller.paycheck.computeSummary();
    const net = await computeJobNetPayPerCheck(ctx.rawDb, jobId, new Date());
    if ("refusal" in net) throw new Error(net.refusal);
    return {
      taxYear: s.taxYear,
      ficaWages: s.householdIncome!.ficaWages,
      deductions: s.householdTax!.wageAgi - s.householdTax!.taxableIncome,
      iraLimit: s.rothIra!.people[0]!.iraLimit,
      netPerCheck: net.netPayPerCheck,
    };
  } finally {
    ctx.cleanup();
    vi.useRealTimers();
  }
}

describe("paycheck: ages and the law's dates follow the year being priced", () => {
  it("prices 2028 on 2027's tables", async () => {
    expect((await priced(IN_2028, "1990-06-01")).taxYear).toBe(2027);
  });

  // Turning 65 in 2028 (born 1963) reads as one already 65 in 2027 (born 1962).
  it("65 this year: the 65+ add-on and the senior deduction", async () => {
    const turning = await priced(IN_2028, "1963-06-01");
    const already = await priced(IN_2028, "1962-06-01");
    expect(turning.deductions).toBeCloseTo(already.deductions, 2);
  });

  it("55 this year: the HSA catch-up stays out of FICA wages", async () => {
    const turning = await priced(IN_2028, "1973-06-01");
    const already = await priced(IN_2028, "1972-06-01");
    expect(turning.ficaWages).toBeCloseTo(already.ficaWages, 2);
    expect(turning.netPerCheck).toBeCloseTo(already.netPerCheck, 2);
  });

  it("50 this year: the Roth IRA catch-up", async () => {
    const turning = await priced(IN_2028, "1978-06-01");
    const already = await priced(IN_2028, "1977-06-01");
    expect(turning.iraLimit).toBe(already.iraLimit);
  });

  // The senior deduction's law ends with 2028: $6,000 for one person 65+ in 2028, none in 2029.
  it("the senior deduction ends with its law's last year, whatever the tables' year", async () => {
    const in2028 = await priced(IN_2028, "1960-06-01");
    const in2029 = await priced(IN_2029, "1960-06-01");
    expect(in2028.deductions - in2029.deductions).toBeCloseTo(6_000, 2);
  });
});
