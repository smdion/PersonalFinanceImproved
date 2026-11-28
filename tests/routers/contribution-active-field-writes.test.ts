/**
 * Every save, patch and edit of contribution_active_fields goes through one writer (mergeActiveFields):
 * on a root or bucket this version can't read, or an entry holding a field it can't read,
 * nothing stored is lost and nothing throws but a clean refusal.
 */
import "./setup-mocks";
import { describe, expect, it, vi } from "vitest";
import {
  adminSession,
  createTestCaller,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import { applyContributionAccountEditsBatch } from "@/server/services/contributions/account-edits";
import { refreshEntryRates } from "@/server/services/contributions/match-writes";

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
} as const;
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
