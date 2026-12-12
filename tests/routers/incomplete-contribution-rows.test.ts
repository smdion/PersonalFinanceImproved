/** A contribution row that counts as $0 for want of pay (rowPaySchedule's `incomplete`) is named
 *  in a note on the Contributions and Paycheck pages: a per-check row with no single pay schedule,
 *  and a stored joint percent row. Invented household only. */
import "./setup-mocks";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import { contributionRouter } from "@/server/routers/contribution";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  paycheck: paycheckRouter,
});

const AS_OF = new Date("2026-03-07T12:00:00");
const PER_CHECK =
  "is set per paycheck, but no single pay schedule applies to it.";

afterEach(() => vi.useRealTimers());

/** Both pages' summaries with one profile setting each row's method and value. */
async function summaries(
  ctx: Awaited<ReturnType<typeof createTestCaller>>,
  fields: Record<number, Record<string, string>>,
) {
  const contributionProfileId = seedContributionProfile(ctx.db, {
    name: "Rows",
    contributionActiveFields: { contributionAccounts: fields },
  });
  return {
    contribution: await ctx.caller.contribution.computeSummary({
      contributionProfileId,
    }),
    paycheck: await ctx.caller.paycheck.computeSummary({
      contributionProfileId,
    }),
  };
}

describe("a contribution row with no pay to run on", () => {
  it("names a joint per-check row whose household jobs pay on different schedules", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
    const ctx = await createTestCaller(adminSession);
    try {
      const alex = await seedPerson(ctx.db, "Alex");
      const sam = await seedPerson(ctx.db, "Sam");
      seedJob(ctx.db, alex, { annualSalary: "90000", payPeriod: "biweekly" });
      seedJob(ctx.db, sam, { annualSalary: "60000", payPeriod: "monthly" });
      const joint = seedContributionAccount(ctx.db, {
        personId: null,
        ownership: "joint",
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        isPayrollDeducted: false,
      });
      const { contribution, paycheck } = await summaries(ctx, {
        [joint]: {
          contributionMethod: "fixed_per_period",
          contributionValue: "100",
        },
      });
      expect(contribution.jointAccountTypes).toMatchObject([
        { employeeContrib: 0 },
      ]);
      expect(paycheck.jointContribs).toMatchObject([
        { id: joint, monthly: 0, incomplete: true },
      ]);
      const note = expect.stringContaining(`Brokerage ${PER_CHECK}`);
      expect(contribution.unknownTypeNotes).toEqual([note]);
      expect(paycheck.unknownTypeNotes).toEqual([note]);
    } finally {
      ctx.cleanup();
    }
  });

  it("names a person's per-check row when that person has no current job", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
    const ctx = await createTestCaller(adminSession);
    try {
      const alex = await seedPerson(ctx.db, "Alex");
      seedJob(ctx.db, alex, { annualSalary: "90000", payPeriod: "biweekly" });
      const sam = await seedPerson(ctx.db, "Sam");
      const ira = seedContributionAccount(ctx.db, {
        personId: sam,
        accountType: "ira",
        taxTreatment: "tax_free",
        isPayrollDeducted: false,
      });
      const { contribution, paycheck } = await summaries(ctx, {
        [ira]: {
          contributionMethod: "fixed_per_period",
          contributionValue: "200",
        },
      });
      const note = expect.stringContaining(PER_CHECK);
      expect(contribution.unknownTypeNotes).toEqual([note]);
      expect(paycheck.unknownTypeNotes).toEqual([note]);
    } finally {
      ctx.cleanup();
    }
  });

  it("names a person's percent row when no current job's Salary Profile pay applies", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
    const ctx = await createTestCaller(adminSession);
    try {
      const alex = await seedPerson(ctx.db, "Alex");
      seedJob(ctx.db, alex, { annualSalary: "90000", payPeriod: "biweekly" });
      const sam = await seedPerson(ctx.db, "Sam");
      const ira = seedContributionAccount(ctx.db, {
        personId: sam,
        accountType: "ira",
        taxTreatment: "tax_free",
        isPayrollDeducted: false,
      });
      const { contribution, paycheck } = await summaries(ctx, {
        [ira]: {
          contributionMethod: "percent_of_salary",
          contributionValue: "5",
        },
      });
      const note = expect.stringContaining(
        "is set as a percent of pay, but no current job's salary in the Salary Profile applies to it",
      );
      expect(contribution.unknownTypeNotes).toEqual([note]);
      expect(paycheck.unknownTypeNotes).toEqual([note]);
    } finally {
      ctx.cleanup();
    }
  });

  it("names a stored joint percent row: it has no pay of its own", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
    const ctx = await createTestCaller(adminSession);
    try {
      const alex = await seedPerson(ctx.db, "Alex");
      seedJob(ctx.db, alex, { annualSalary: "90000", payPeriod: "biweekly" });
      const joint = seedContributionAccount(ctx.db, {
        personId: null,
        ownership: "joint",
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        isPayrollDeducted: false,
      });
      const { contribution } = await summaries(ctx, {
        [joint]: {
          contributionMethod: "percent_of_salary",
          contributionValue: "5",
        },
      });
      expect(contribution.jointAccountTypes).toMatchObject([
        { employeeContrib: 0 },
      ]);
      expect(contribution.unknownTypeNotes).toEqual([
        expect.stringContaining("Brokerage is a joint account with no job"),
      ]);
    } finally {
      ctx.cleanup();
    }
  });

  it("adds no note for a per-check row its person's job pays", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
    const ctx = await createTestCaller(adminSession);
    try {
      const alex = await seedPerson(ctx.db, "Alex");
      const jobId = seedJob(ctx.db, alex, {
        annualSalary: "90000",
        payPeriod: "biweekly",
      });
      const row = seedContributionAccount(ctx.db, { personId: alex, jobId });
      const { contribution, paycheck } = await summaries(ctx, {
        [row]: {
          contributionMethod: "fixed_per_period",
          contributionValue: "100",
        },
      });
      expect(contribution.unknownTypeNotes).toEqual([]);
      expect(paycheck.unknownTypeNotes).toEqual([]);
    } finally {
      ctx.cleanup();
    }
  });
});
