/**
 * A budget-linked edit and a match type change write through mergeActiveFieldsIfPresent:
 * on a root or bucket this version can't read, or an entry holding a field it can't read,
 * nothing stored is lost and nothing throws.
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

describe("contribution active-field writers on data this version can't read", () => {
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
});
