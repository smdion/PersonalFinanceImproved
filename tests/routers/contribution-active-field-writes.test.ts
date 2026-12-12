/**
 * Every save, patch and edit of contribution_active_fields goes through one writer (mergeActiveFields):
 * on a root or bucket this version can't read, or an entry holding a field it can't read,
 * nothing stored is lost and nothing throws but a clean refusal.
 */
import "./setup-mocks";
import { describe, expect, it, vi } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
  seedSavingsGoal,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import {
  computeJobNetPayPerCheck,
  requireJobNetPay,
} from "@/server/services/paycheck/job-net-pay";
import { applyContributionAccountEditsBatch } from "@/server/services/contributions/account-edits";
import { refreshEntryRates } from "@/server/services/contributions/match-writes";
import { contributionProfileRouter } from "@/server/routers/contribution-profiles";
import { salaryProfileRouter } from "@/server/routers/salary-profiles";
import { savingsRouter } from "@/server/routers/savings";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({
  contributionProfile: contributionProfileRouter,
  paycheck: paycheckRouter,
  salaryProfile: salaryProfileRouter,
  savings: savingsRouter,
});

const REFUSED =
  /can't be read by this version of Ledgr, so they can't be changed/;
const PARTIAL = {
  contributionValue: "100",
  contributionMethod: "fixed_monthly",
  employerMatchType: "from_a_newer_ledgr",
};

/** Each stored root, as raw JSON text with `{a}` for the account's id. */
const ROOTS = {
  array: "[1,2]",
  string: '"text"',
  null: "null",
  numberBucket: '{"contributionAccounts":5,"deductions":{}}',
  partialEntry: JSON.stringify({
    contributionAccounts: { "{a}": PARTIAL },
    deductions: {},
  }),
  // A lone rate beside a type this version can't read, on a non-percent account.
  heldMatchType: JSON.stringify({
    contributionAccounts: {
      "{a}": { ...PARTIAL, employerMatchRate: "0.5" },
    },
    deductions: {},
  }),
} as const;
const MATCH_FIELDS = [
  "employerMatchType",
  "employerMatchValue",
  "employerMatchRate",
] as const;
type RootCase = keyof typeof ROOTS;

async function withRoot(
  rootCase: RootCase,
  run: (t: Awaited<ReturnType<typeof setUp>>) => Promise<void>,
) {
  const t = await setUp(rootCase);
  try {
    await run(t);
  } finally {
    vi.restoreAllMocks();
    t.cleanup();
  }
}

async function setUp(rootCase: RootCase) {
  const ctx = await createTestCaller(adminSession);
  vi.spyOn(console, "log").mockImplementation(() => {});
  const personId = await seedPerson(ctx.db, "Writer Case");
  const jobId = seedJob(ctx.db, personId);
  const accountId = seedContributionAccount(ctx.db, { personId, jobId });
  const profileId = seedContributionProfile(ctx.db, { name: "Odd root" });
  const raw = ROOTS[rootCase].replace("{a}", String(accountId));
  ctx.sqlite
    .prepare(
      "UPDATE contribution_profiles SET contribution_active_fields = ? WHERE id = ?",
    )
    .run(raw, profileId);
  const stored = (): unknown =>
    JSON.parse(
      (
        ctx.sqlite
          .prepare(
            "SELECT contribution_active_fields AS f FROM contribution_profiles WHERE id = ?",
          )
          .get(profileId) as { f: string }
      ).f,
    );
  return { ...ctx, accountId, profileId, raw, stored };
}

const ALL: RootCase[] = [
  "array",
  "string",
  "null",
  "numberBucket",
  "partialEntry",
];
const UNREADABLE_ROOTS: RootCase[] = ["array", "string", "null"];

describe("contribution active-field writers on data this version can't read", () => {
  it.each(ALL)("a rename leaves the stored fields as they are (%s)", (c) =>
    withRoot(c, async ({ caller, profileId, raw, stored }) => {
      await caller.contributionProfile.update({ id: profileId, name: "New" });
      expect(stored()).toEqual(JSON.parse(raw));
    }),
  );

  it.each(ALL)("a budget-linked edit leaves them as they are (%s)", (c) =>
    withRoot(c, async ({ rawDb, accountId, profileId, raw, stored }) => {
      const edit = { contributionAccountId: accountId, monthlyAmount: 50 };
      await applyContributionAccountEditsBatch(
        rawDb,
        [{ ...edit, contributionProfileId: profileId }],
        async () => {},
      );
      expect(stored()).toEqual(JSON.parse(raw));
    }),
  );

  it.each(ALL)(
    "an account's match type change leaves them as they are (%s)",
    (c) =>
      withRoot(c, async ({ rawDb, accountId, raw, stored }) => {
        await refreshEntryRates(
          rawDb,
          accountId,
          { employerMatchType: "none", employerMatchValue: null },
          {
            employerMatchType: "percent_of_contribution",
            employerMatchValue: "50",
          },
        );
        expect(stored()).toEqual(JSON.parse(raw));
      }),
  );

  it.each([...UNREADABLE_ROOTS, "numberBucket" as const])(
    "an account patch is refused and writes nothing (%s)",
    (c) =>
      withRoot(c, async ({ caller, accountId, profileId, raw, stored }) => {
        await expect(
          caller.contributionProfile.setAccountActiveFields({
            profileId,
            accountId,
            fields: {
              contributionValue: "10",
              contributionMethod: "fixed_monthly",
            },
          }),
        ).rejects.toThrow(REFUSED);
        expect(stored()).toEqual(JSON.parse(raw));
      }),
  );

  it.each(UNREADABLE_ROOTS)(
    "a deduction patch is refused and writes nothing (%s)",
    (c) =>
      withRoot(c, async ({ caller, profileId, raw, stored }) => {
        await expect(
          caller.contributionProfile.setDeductionActiveFields({
            profileId,
            deductionId: 1,
            fields: { amountPerPeriod: "5" },
          }),
        ).rejects.toThrow(REFUSED);
        expect(stored()).toEqual(JSON.parse(raw));
      }),
  );

  it("a deduction patch keeps a contributions bucket that isn't an object", () =>
    withRoot("numberBucket", async ({ caller, profileId, stored }) => {
      await caller.contributionProfile.setDeductionActiveFields({
        profileId,
        deductionId: 1,
        fields: { amountPerPeriod: "5" },
      });
      expect(stored()).toEqual({
        contributionAccounts: 5,
        deductions: { "1": { amountPerPeriod: "5" } },
      });
    }));

  it("an account patch keeps the entry's field it can't read, unless it unsets it", () =>
    withRoot(
      "partialEntry",
      async ({ caller, accountId, profileId, stored }) => {
        const fields = {
          contributionValue: "10",
          contributionMethod: "fixed_monthly" as const,
        };
        await caller.contributionProfile.setAccountActiveFields({
          profileId,
          accountId,
          fields,
        });
        expect(stored()).toEqual({
          contributionAccounts: {
            [accountId]: { ...PARTIAL, contributionValue: "10" },
          },
          deductions: {},
        });
        await caller.contributionProfile.setAccountActiveFields({
          profileId,
          accountId,
          fields,
          unset: ["employerMatchType"],
        });
        expect(stored()).toEqual({
          contributionAccounts: { [accountId]: fields },
          deductions: {},
        });
      },
    ));

  it("a job's net pay isn't stored while an entry for its accounts or deductions can't be read", async () => {
    const ctx = await createTestCaller(adminSession);
    vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const personId = await seedPerson(ctx.db, "Net Pay Case");
      const jobId = seedJob(ctx.db, personId, { anchorPayDate: "2026-01-02" });
      const accountId = seedContributionAccount(ctx.db, { personId, jobId });
      const otherPersonId = await seedPerson(ctx.db, "Other Person");
      const otherAccountId = seedContributionAccount(ctx.db, {
        personId: otherPersonId,
        jobId: seedJob(ctx.db, otherPersonId),
      });
      const [deduction] = ctx.db
        .insert(schema.paycheckDeductions)
        .values({ jobId, deductionName: "Dental", isPretax: true })
        .returning()
        .all();
      const profileId = seedContributionProfile(ctx.db, { name: "Active" });
      await ctx.caller.contributionProfile.setActive({ id: profileId });
      const setStored = (fields: unknown) =>
        ctx.sqlite
          .prepare(
            "UPDATE contribution_profiles SET contribution_active_fields = ? WHERE id = ?",
          )
          .run(JSON.stringify(fields), profileId);
      const entry = {
        contributionValue: "500",
        contributionMethod: "fixed_monthly",
      };
      const unreadable = { ...entry, contributionMethod: "from_a_newer_ledgr" };
      setStored({
        contributionAccounts: { [accountId]: entry },
        deductions: {},
      });
      const rules = [
        {
          from: "2026-01",
          to: null,
          splits: [{ goalId: seedSavingsGoal(ctx.db), pct: 100 }],
        },
      ];
      await ctx.caller.savings.extraPaycheckRouting.save({ jobId, rules });
      const storedPay = () => {
        const [row] = ctx.db.select().from(schema.salaryProfiles).all();
        const salaries = row!.salaries as Record<
          string,
          { extraPaycheckRouting: { baseNetPayPerCheck: number } }
        >;
        return {
          row: row!,
          pay: salaries[jobId]!.extraPaycheckRouting.baseNetPayPerCheck,
        };
      };
      const before = storedPay().pay;

      setStored({
        contributionAccounts: {
          [accountId]: entry,
          [otherAccountId]: unreadable,
        },
        deductions: {},
      });
      // Another person's entry counts too: the IRS cap spans the household.
      const elsewhere = requireJobNetPay(
        await computeJobNetPayPerCheck(ctx.rawDb, jobId, new Date()),
      );
      expect(elsewhere.unstorableNotes).toEqual([
        expect.stringMatching(
          /^The saved contribution for .+ in Contribution Profile "Active" can't be read/,
        ),
      ]);

      setStored({
        contributionAccounts: { [accountId]: unreadable },
        deductions: { [deduction!.id]: { amountPerPeriod: { cents: 1 } } },
      });
      const pay = requireJobNetPay(
        await computeJobNetPayPerCheck(ctx.rawDb, jobId, new Date()),
      );
      expect(pay.netPayPerCheck).not.toBe(before);
      expect(pay.unstorableNotes).toEqual([
        expect.stringMatching(
          /^The saved contribution for .+ in Contribution Profile "Active" can't be read/,
        ),
        expect.stringMatching(
          /^The saved deduction for Dental in Contribution Profile "Active" can't be read/,
        ),
      ]);
      const refusal = pay.unstorableNotes.join(" ");
      await expect(
        ctx.caller.savings.extraPaycheckRouting.save({ jobId, rules }),
      ).rejects.toThrow(refusal);
      await expect(
        ctx.caller.savings.extraPaycheckRouting.saveGrowth({
          jobId,
          yearlyGrowth: {},
        }),
      ).rejects.toThrow(refusal);
      // The Savings panel shows no figure it wouldn't store, and says why.
      const jobs = await ctx.caller.savings.extraPaycheckRouting.list({
        withNetPay: true,
      });
      expect(jobs.find((j) => j.id === jobId)?.netPay).toEqual({
        perCheck: null,
        missing: refusal,
      });
      const { row } = storedPay();
      await ctx.caller.salaryProfile.update({
        id: row.id,
        salaries: row.salaries as never,
      });
      expect(storedPay().pay).toBe(before);
    } finally {
      vi.restoreAllMocks();
      ctx.cleanup();
    }
  });

  describe("an entry's match terms beside a match field it can't read", () => {
    /** The entry's match fields as stored, as JSON text each. */
    const matchOf = (root: unknown, accountId: number) => {
      const entry = (
        root as {
          contributionAccounts: Record<string, Record<string, unknown>>;
        }
      ).contributionAccounts[accountId]!;
      return MATCH_FIELDS.map((f) => JSON.stringify(entry[f]));
    };

    it("a patch sending no match terms leaves them byte-identical", () =>
      withRoot(
        "heldMatchType",
        async ({ caller, accountId, profileId, raw, stored }) => {
          await caller.contributionProfile.setAccountActiveFields({
            profileId,
            accountId,
            fields: { contributionValue: "200" },
          });
          expect(matchOf(stored(), accountId)).toEqual(
            matchOf(JSON.parse(raw), accountId),
          );
        },
      ));

    it("a whole save resending them as read leaves them byte-identical", () =>
      withRoot(
        "heldMatchType",
        async ({ caller, accountId, profileId, raw, stored }) => {
          await caller.contributionProfile.update({
            id: profileId,
            contributionActiveFields: {
              contributionAccounts: {
                [accountId]: {
                  contributionValue: "200",
                  contributionMethod: "fixed_monthly",
                  employerMatchRate: "0.5",
                },
              },
              deductions: {},
            },
          });
          expect(matchOf(stored(), accountId)).toEqual(
            matchOf(JSON.parse(raw), accountId),
          );
        },
      ));

    it.each(["patch", "update"] as const)(
      "a %s sending match terms leaves out the field it can't read",
      (write) =>
        withRoot(
          "heldMatchType",
          async ({ caller, accountId, profileId, stored }) => {
            const entry = {
              contributionValue: "100",
              contributionMethod: "fixed_monthly" as const,
              employerMatchValue: "25",
            };
            if (write === "patch")
              await caller.contributionProfile.setAccountActiveFields({
                profileId,
                accountId,
                fields: { employerMatchValue: "25" },
              });
            else
              await caller.contributionProfile.update({
                id: profileId,
                contributionActiveFields: {
                  contributionAccounts: { [accountId]: entry },
                  deductions: {},
                },
              });
            expect(stored()).toEqual({
              contributionAccounts: { [accountId]: entry },
              deductions: {},
            });
          },
        ),
    );
  });

  it("a whole save that sets an entry replaces a root it can't read", () =>
    withRoot("null", async ({ caller, accountId, profileId, stored }) => {
      const entry = {
        contributionValue: "10",
        contributionMethod: "fixed_monthly" as const,
      };
      await caller.contributionProfile.update({
        id: profileId,
        contributionActiveFields: {
          contributionAccounts: { [accountId]: entry },
          deductions: {},
        },
      });
      expect(stored()).toEqual({
        contributionAccounts: { [accountId]: entry },
        deductions: {},
      });
    }));
});
