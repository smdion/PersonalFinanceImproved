/** A joint account with no job takes no percent (owner, "Joint percent rows"): every write that sets
 *  a method or a match type refuses one, read over the account's stored fields. Nor does it take
 *  Payroll Deduction: an account save refuses one, over the stored fields. */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import {
  JOINT_PAYROLL_REFUSED,
  JOINT_PERCENT_REFUSED,
} from "@/lib/config/display-labels";
import { contributionRouter } from "@/server/routers/contribution";
import { contributionProfileRouter } from "@/server/routers/contribution-profiles";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  contributionProfile: contributionProfileRouter,
});

describe("a joint account with no job takes no percent", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let joint: number;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    cleanup = ctx.cleanup;
    db = ctx.db;
    joint = seedContributionAccount(ctx.db, {
      personId: null,
      ownership: "joint",
      accountType: "brokerage",
      parentCategory: "Portfolio",
      taxTreatment: "after_tax",
      employerMatchType: "none",
    });
    profileId = seedContributionProfile(ctx.db, {
      name: "Joint dollars",
      contributionActiveFields: {
        contributionAccounts: {
          [joint]: {
            contributionMethod: "fixed_monthly",
            contributionValue: "100",
          },
        },
      },
    });
  });

  afterAll(() => cleanup());

  it("a profile can't give it a match on a percent of its contribution", async () => {
    await expect(
      caller.contributionProfile.setAccountActiveFields({
        profileId,
        accountId: joint,
        fields: { employerMatchType: "percent_of_contribution" },
      }),
    ).rejects.toThrow(JOINT_PERCENT_REFUSED.match);
    await expect(
      caller.contributionProfile.update({
        id: profileId,
        contributionActiveFields: {
          contributionAccounts: {
            [joint]: {
              contributionMethod: "fixed_monthly",
              contributionValue: "100",
              employerMatchType: "percent_of_contribution",
            },
          },
          deductions: {},
        },
      }),
    ).rejects.toThrow(JOINT_PERCENT_REFUSED.match);
  });

  it("a profile can't give it a percent of salary", async () => {
    await expect(
      caller.contributionProfile.setAccountActiveFields({
        profileId,
        accountId: joint,
        fields: { contributionMethod: "percent_of_salary" },
      }),
    ).rejects.toThrow(JOINT_PERCENT_REFUSED.salary);
  });

  describe("Payroll Deduction: it has no paycheck", () => {
    const account = {
      personId: null,
      ownership: "joint" as const,
      accountType: "brokerage" as const,
      parentCategory: "Portfolio" as const,
      taxTreatment: "after_tax" as const,
      employerMatchType: "none" as const,
    };

    it("a new one is refused, naming the field", async () => {
      await expect(
        caller.contribution.accounts.create({
          ...account,
          isPayrollDeducted: true,
        }),
      ).rejects.toThrow(JOINT_PAYROLL_REFUSED);
      await expect(
        caller.contribution.accounts.create({
          ...account,
          isPayrollDeducted: false,
        }),
      ).resolves.toBeTruthy();
    });

    it("an edit can't set it, and can't keep a stored one", async () => {
      await expect(
        caller.contribution.accounts.update({
          id: joint,
          ...account,
          isPayrollDeducted: true,
        }),
      ).rejects.toThrow(JOINT_PAYROLL_REFUSED);
      const stored = seedContributionAccount(db, {
        ...account,
        isPayrollDeducted: true,
      });
      await expect(
        caller.contribution.accounts.update({
          id: stored,
          ...account,
          label: "Renamed",
        }),
      ).rejects.toThrow(JOINT_PAYROLL_REFUSED);
      await expect(
        caller.contribution.accounts.update({
          id: stored,
          ...account,
          isPayrollDeducted: false,
        }),
      ).resolves.toMatchObject({ isPayrollDeducted: false });
    });

    it("a direct caller's undefined field reads as the stored one, as the write keeps it", async () => {
      const storedNoJob = seedContributionAccount(db, {
        ...account,
        isPayrollDeducted: true,
      });
      await expect(
        caller.contribution.accounts.update({
          id: storedNoJob,
          ...account,
          isPayrollDeducted: undefined,
        }),
      ).rejects.toThrow(JOINT_PAYROLL_REFUSED);
      const personId = await seedPerson(db);
      const jobId = seedJob(db, personId);
      const storedWithJob = seedContributionAccount(db, {
        ...account,
        jobId,
        isPayrollDeducted: true,
      });
      await expect(
        caller.contribution.accounts.update({
          id: storedWithJob,
          ...account,
          jobId: undefined,
          label: "Renamed",
        }),
      ).resolves.toMatchObject({ jobId, isPayrollDeducted: true });
    });
  });

  it("a dollar amount and a dollar match still save", async () => {
    await expect(
      caller.contributionProfile.setAccountActiveFields({
        profileId,
        accountId: joint,
        fields: {
          contributionValue: "200",
          employerMatchType: "dollar_match",
          employerMatchValue: "500",
        },
      }),
    ).resolves.toBeTruthy();
  });

  it("an edit that leaves out the job reads the stored one", async () => {
    const account = {
      personId: null,
      ownership: "joint" as const,
      accountType: "brokerage" as const,
      parentCategory: "Portfolio" as const,
      taxTreatment: "after_tax" as const,
      employerMatchType: "percent_of_contribution" as const,
    };
    const personId = await seedPerson(db, "Joint earner");
    const withJob = seedContributionAccount(db, {
      ...account,
      jobId: seedJob(db, personId),
    });
    await expect(
      caller.contribution.accounts.update({
        id: withJob,
        ...account,
        label: "Renamed",
      }),
    ).resolves.toMatchObject({ label: "Renamed" });
    const noJob = seedContributionAccount(db, account);
    await expect(
      caller.contribution.accounts.update({
        id: noJob,
        ...account,
        label: "Renamed",
      }),
    ).rejects.toThrow(JOINT_PERCENT_REFUSED.match);
  });
});

describe("a stored joint account with no job on Payroll Deduction", () => {
  let cleanup: () => void;
  afterAll(() => cleanup());

  it("reads as a yearly contribution outside payroll, with a note naming it", async () => {
    const ctx = await createTestCaller();
    cleanup = ctx.cleanup;
    const stored = seedContributionAccount(ctx.db, {
      personId: null,
      ownership: "joint",
      accountType: "brokerage",
      parentCategory: "Portfolio",
      taxTreatment: "after_tax",
      employerMatchType: "none",
      isPayrollDeducted: true,
    });
    const contributionProfileId = seedContributionProfile(ctx.db, {
      name: "Stored",
      contributionActiveFields: {
        contributionAccounts: {
          [stored]: {
            contributionMethod: "fixed_monthly",
            contributionValue: "100",
          },
        },
      },
    });
    const summary = await ctx.caller.contribution.computeSummary({
      contributionProfileId,
    });
    expect(summary.jointAccountTypes).toMatchObject([
      {
        employeeContrib: 1200,
        nonPayrollContrib: 1200,
        payrollDeductedContrib: 0,
      },
    ]);
    expect(summary.unknownTypeNotes).toEqual([
      expect.stringContaining(
        'Brokerage is a joint account with no job, saved with "Payroll Deduction" on.',
      ),
    ]);
  });
});
