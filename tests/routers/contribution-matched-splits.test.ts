/**
 * Two splits of one account at the employer (one match group) that a Contribution Profile
 * leaves each with an employer match: every save that would add one is refused, naming the
 * splits; one already stored is matched once, saved over, and named in the notes.
 */
import "./setup-mocks";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  adminSession,
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
  seedSavingsGoal,
} from "./setup";
import {
  computeJobNetPayPerCheck,
  requireJobNetPay,
} from "@/server/services/paycheck/job-net-pay";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { contributionProfileNotes } from "@/server/services/contributions/active-field-notes";
import { contributionRouter } from "@/server/routers/contribution";
import { contributionProfileRouter } from "@/server/routers/contribution-profiles";
import { savingsRouter } from "@/server/routers/savings";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  contributionProfile: contributionProfileRouter,
  savings: savingsRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

const AMOUNT = {
  contributionValue: "5",
  contributionMethod: "percent_of_salary" as const,
};
/** The match terms as a save sends them. */
const MATCH = {
  employerMatchType: "percent_of_contribution" as const,
  employerMatchValue: "50",
  employerMaxMatchPct: "0.06",
};
/** The match terms as a profile entry stores them. */
const STORED_MATCH = {
  employerMatchType: "percent_of_contribution" as const,
  employerMatchRate: "0.5",
  employerMaxMatchPct: "0.06",
};
const REFUSED =
  /^Only one of .+ and .+ can have the employer match: they are splits of one account at the employer\.$/;
const REFUSED_IN_SPLITS =
  /^Only one of .+ and .+ can have the employer match in the Contribution Profile "Splits": they are splits of one account at the employer\.$/;
const NOTE =
  /^These splits of one account at the employer each have an employer match in the Contribution Profile "Splits": .+ and .+\. The projection matches them once, on .+'s terms\. Set the match on one of them only, on the Contributions page with that profile open\.$/;

/** A person with a job and two splits of its 401(k): pre-tax and Roth, no column match. */
async function twoSplits() {
  const t = await createTestCaller(adminSession);
  const personId = await seedPerson(t.db, "Two Splits");
  const jobId = seedJob(t.db, personId, { employerName: "Invented Co" });
  const pre = seedContributionAccount(t.db, { personId, jobId });
  const roth = seedContributionAccount(t.db, {
    personId,
    jobId,
    taxTreatment: "tax_free",
  });
  /** A profile holding `entries` by account id. */
  const profile = (
    entries: Record<number, Record<string, unknown>>,
    name = "Splits",
  ) =>
    seedContributionProfile(t.db, {
      name,
      contributionActiveFields: { contributionAccounts: entries },
    });
  /** contribution.accounts.update with the account's whole shape. */
  const updateAccount = (id: number, fields: Record<string, unknown>) =>
    t.caller.contribution.accounts.update({
      id,
      personId,
      jobId,
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "tax_free",
      employerMatchType: "none",
      ...fields,
    });
  return { ...t, personId, jobId, pre, roth, profile, updateAccount };
}

describe("a profile save that adds a matched split", () => {
  it("is refused when a match is set on a split saved with an amount and no match", async () => {
    const t = await twoSplits();
    try {
      const profileId = t.profile({
        [t.pre]: { ...AMOUNT, ...STORED_MATCH },
        [t.roth]: AMOUNT,
      });
      await expect(
        t.caller.contributionProfile.setAccountActiveFields({
          profileId,
          accountId: t.roth,
          fields: MATCH,
        }),
      ).rejects.toThrow(REFUSED);
      // Saving it with no match still goes through.
      await t.caller.contributionProfile.setAccountActiveFields({
        profileId,
        accountId: t.roth,
        fields: { contributionValue: "2" },
      });
    } finally {
      t.cleanup();
    }
  });

  it("is refused when an update changes only the match fields", async () => {
    const t = await twoSplits();
    try {
      const profileId = t.profile({
        [t.pre]: { ...AMOUNT, ...STORED_MATCH },
        [t.roth]: AMOUNT,
      });
      await expect(
        t.caller.contributionProfile.update({
          id: profileId,
          contributionActiveFields: {
            contributionAccounts: {
              [t.pre]: { ...AMOUNT, ...MATCH },
              [t.roth]: { ...AMOUNT, ...MATCH },
            },
          },
        }),
      ).rejects.toThrow(REFUSED);
    } finally {
      t.cleanup();
    }
  });

  it("is refused when a new profile holds two matched splits", async () => {
    const t = await twoSplits();
    try {
      await expect(
        t.caller.contributionProfile.create({
          name: "New",
          contributionActiveFields: {
            contributionAccounts: {
              [t.pre]: { ...AMOUNT, ...MATCH },
              [t.roth]: { ...AMOUNT, ...MATCH },
            },
          },
        }),
      ).rejects.toThrow(REFUSED);
    } finally {
      t.cleanup();
    }
  });
});

describe("two matched splits already stored", () => {
  it("save an amount edit, by either save", async () => {
    const t = await twoSplits();
    try {
      const profileId = t.profile({
        [t.pre]: { ...AMOUNT, ...STORED_MATCH },
        [t.roth]: { ...AMOUNT, ...STORED_MATCH },
      });
      await t.caller.contributionProfile.setAccountActiveFields({
        profileId,
        accountId: t.roth,
        fields: { contributionValue: "7" },
      });
      await t.caller.contributionProfile.update({
        id: profileId,
        contributionActiveFields: {
          contributionAccounts: {
            [t.pre]: { ...STORED_MATCH, ...AMOUNT, contributionValue: "6" },
            [t.roth]: { ...STORED_MATCH, ...AMOUNT, contributionValue: "7" },
          },
        },
      });
    } finally {
      t.cleanup();
    }
  });

  it("are named in the projection's notes for a switched-to profile, on its page and on the Contributions page", async () => {
    const t = await twoSplits();
    try {
      const activeId = t.profile({ [t.pre]: AMOUNT }, "Active");
      const switchId = t.profile({
        [t.pre]: { ...AMOUNT, ...STORED_MATCH },
        [t.roth]: { ...AMOUNT, ...STORED_MATCH },
      });
      const [switchRow] = await t.db
        .select()
        .from(sqliteSchema.contributionProfiles)
        .where(eq(sqliteSchema.contributionProfiles.id, switchId));
      const data = await fetchRetirementData(t.rawDb, {
        contributionProfileId: activeId,
      });
      expect(
        contributionProfileNotes(data, new Map([[switchId, switchRow!]])),
      ).toEqual([expect.stringMatching(NOTE)]);
      const detail = await t.caller.contributionProfile.getById({
        id: switchId,
      });
      expect(detail!.notes).toEqual([expect.stringMatching(NOTE)]);
      const summary = await t.caller.contribution.computeSummary({
        contributionProfileId: switchId,
      });
      expect(summary.unknownTypeNotes).toEqual([expect.stringMatching(NOTE)]);
    } finally {
      t.cleanup();
    }
  });

  it("keep a job's net pay from being stored while active, named", async () => {
    const t = await twoSplits();
    vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const profileId = t.profile({
        [t.pre]: { ...AMOUNT, ...STORED_MATCH },
        [t.roth]: AMOUNT,
      });
      await t.caller.contributionProfile.setActive({ id: profileId });
      const rules = [
        {
          from: "2026-01",
          to: null,
          splits: [{ goalId: seedSavingsGoal(t.db), pct: 100 }],
        },
      ];
      // One matched split: the figure is stored.
      await t.caller.savings.extraPaycheckRouting.save({
        jobId: t.jobId,
        rules,
      });
      t.sqlite
        .prepare(
          "UPDATE contribution_profiles SET contribution_active_fields = ? WHERE id = ?",
        )
        .run(
          JSON.stringify({
            contributionAccounts: {
              [t.pre]: { ...AMOUNT, ...STORED_MATCH },
              [t.roth]: { ...AMOUNT, ...STORED_MATCH },
            },
          }),
          profileId,
        );
      // The match counts toward the IRS limits, so the chosen terms can move net pay.
      const pay = requireJobNetPay(
        await computeJobNetPayPerCheck(t.rawDb, t.jobId, new Date()),
      );
      expect(pay.unstorableNotes).toEqual([expect.stringMatching(NOTE)]);
      await expect(
        t.caller.savings.extraPaycheckRouting.save({ jobId: t.jobId, rules }),
      ).rejects.toThrow(/^These splits of one account at the employer/);
    } finally {
      t.cleanup();
    }
  });
});

describe("an account save that adds a matched split to a profile", () => {
  it("is refused when it turns on a split's own match, which its entry takes", async () => {
    const t = await twoSplits();
    try {
      t.profile({ [t.pre]: { ...AMOUNT, ...STORED_MATCH }, [t.roth]: AMOUNT });
      await expect(t.updateAccount(t.roth, MATCH)).rejects.toThrow(
        REFUSED_IN_SPLITS,
      );
    } finally {
      t.cleanup();
    }
  });

  it("is refused when it moves a matched account into the group", async () => {
    const t = await twoSplits();
    try {
      const otherJob = seedJob(t.db, t.personId, { employerName: "Other Co" });
      const moving = seedContributionAccount(t.db, {
        personId: t.personId,
        jobId: otherJob,
        taxTreatment: "tax_free",
        employerMatchType: "percent_of_contribution",
        employerMatchRate: "0.5",
        employerMaxMatchPct: "0.06",
      });
      t.profile({ [t.pre]: { ...AMOUNT, ...STORED_MATCH }, [moving]: AMOUNT });
      await expect(
        t.updateAccount(moving, { ...MATCH, jobId: t.jobId }),
      ).rejects.toThrow(REFUSED_IN_SPLITS);
    } finally {
      t.cleanup();
    }
  });

  it("is refused when it turns a matched account back on", async () => {
    const t = await twoSplits();
    try {
      const off = seedContributionAccount(t.db, {
        personId: t.personId,
        jobId: t.jobId,
        taxTreatment: "tax_free",
        employerMatchType: "percent_of_contribution",
        employerMatchRate: "0.5",
        employerMaxMatchPct: "0.06",
        isActive: false,
      });
      t.profile({ [t.pre]: { ...AMOUNT, ...STORED_MATCH }, [off]: AMOUNT });
      await expect(
        t.caller.contribution.accounts.setActive({ id: off, isActive: true }),
      ).rejects.toThrow(REFUSED_IN_SPLITS);
    } finally {
      t.cleanup();
    }
  });

  it("a new matched account joins no profile until its amount is set, which is refused", async () => {
    const t = await twoSplits();
    try {
      const profileId = t.profile({ [t.pre]: { ...AMOUNT, ...STORED_MATCH } });
      const created = await t.caller.contribution.accounts.create({
        personId: t.personId,
        jobId: t.jobId,
        accountType: "401k",
        parentCategory: "Retirement",
        taxTreatment: "tax_free",
        ...MATCH,
      });
      await expect(
        t.caller.contributionProfile.setAccountActiveFields({
          profileId,
          accountId: created!.id,
          fields: AMOUNT,
        }),
      ).rejects.toThrow(REFUSED);
    } finally {
      t.cleanup();
    }
  });
});
