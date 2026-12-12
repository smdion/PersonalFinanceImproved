/**
 * A Contribution Profile whose contribution_active_fields holds a JSON null
 * (a hand edit since the stored-JSON migration, which stores `{}`) reads as
 * setting nothing in net pay per check and the IRS-limit check, and the
 * removal of a deleted row's entries leaves it as stored; an object root
 * reads as before.
 */
import "./setup-mocks";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

import {
  adminSession,
  createTestCallerFor,
  seedAppSetting,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "./setup";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import {
  computeJobNetPayPerCheck,
  requireJobNetPay,
} from "@/server/services/paycheck/job-net-pay";
import { assertWithinIrsLimits } from "@/server/services/contributions/caps";
import { dropContributionActiveFields } from "@/server/data/delete-references";

const createTestCaller = createTestCallerFor({});

/** The outcome of `run`, as a value or the error's message. */
async function outcome(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return { value: await run() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const AS_OF = new Date("2026-03-07T12:00:00");
async function underRoot(root: "null" | "{}") {
  const { db, rawDb, sqlite, cleanup } = await createTestCaller(adminSession);
  try {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const personId = await seedPerson(db, "Null Root");
    const jobId = seedJob(db, personId, { payPeriod: "biweekly" });
    const accountId = seedContributionAccount(db, { personId, jobId });
    const profileId = seedContributionProfile(db, { name: "Hand edited" });
    sqlite
      .prepare("DELETE FROM app_settings WHERE key = ?")
      .run(SK_ACTIVE_CONTRIB_PROFILE_ID);
    seedAppSetting(db, SK_ACTIVE_CONTRIB_PROFILE_ID, profileId);
    sqlite
      .prepare(
        "UPDATE contribution_profiles SET contribution_active_fields = ? WHERE id = ?",
      )
      .run(root, profileId);
    let netPayNotes: string[] = [];
    return {
      netPay: await outcome(async () => {
        const { unstorableNotes, ...figures } = requireJobNetPay(
          await computeJobNetPayPerCheck(rawDb, jobId, AS_OF),
        );
        netPayNotes = unstorableNotes;
        return figures;
      }),
      netPayNotes,
      capCheck: await outcome(() =>
        assertWithinIrsLimits(
          rawDb,
          { profileId: null, touched: [accountId] },
          AS_OF,
        ),
      ),
    };
  } finally {
    vi.restoreAllMocks();
    cleanup();
  }
}

describe("a JSON-null contribution_active_fields root", () => {
  it("reads as setting nothing in net pay and the IRS-limit check, as an empty root does", async () => {
    const empty = await underRoot("{}");
    const nullRoot = await underRoot("null");
    expect(nullRoot.netPay).toEqual(empty.netPay);
    // A root this version can't read is named, so the net pay isn't stored.
    expect(empty.netPayNotes).toEqual([]);
    expect(nullRoot.netPayNotes).toEqual([
      expect.stringMatching(
        /^The saved contributions and deductions in Contribution Profile "Hand edited" can't be read/,
      ),
    ]);
    expect(nullRoot.capCheck).toEqual(empty.capCheck);
    expect(nullRoot.netPay).toHaveProperty("value");
  });
});

describe("dropContributionActiveFields", () => {
  /** Runs the drop of contribution account 7 over one profile whose stored
   *  root is `root`, and returns the root as stored after. */
  async function dropOver(root: string): Promise<string> {
    const { db, rawDb, sqlite, cleanup } = await createTestCaller(adminSession);
    try {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const profileId = seedContributionProfile(db, { name: "Invented" });
      sqlite
        .prepare(
          "UPDATE contribution_profiles SET contribution_active_fields = ? WHERE id = ?",
        )
        .run(root, profileId);
      await dropContributionActiveFields(rawDb, "contributionAccounts", 7);
      return (
        sqlite
          .prepare(
            "SELECT contribution_active_fields AS f FROM contribution_profiles WHERE id = ?",
          )
          .get(profileId) as { f: string }
      ).f;
    } finally {
      vi.restoreAllMocks();
      cleanup();
    }
  }

  it.each(["null", "[1]", JSON.stringify({ contributionAccounts: "odd" })])(
    "leaves a root or bucket that isn't an object as stored: %s",
    async (root) => {
      expect(JSON.parse(await dropOver(root))).toEqual(JSON.parse(root));
    },
  );

  it("drops the row's entry and keeps an entry it can't read as stored", async () => {
    const after = await dropOver(
      JSON.stringify({
        contributionAccounts: { "7": {}, "8": { contributionMethod: "x" } },
        newerBucket: { a: 1 },
      }),
    );
    expect(JSON.parse(after)).toEqual({
      contributionAccounts: { "8": { contributionMethod: "x" } },
      newerBucket: { a: 1 },
    });
  });

  it("drops the row's entry from an object root, keeping the rest", async () => {
    const after = await dropOver(
      JSON.stringify({
        contributionAccounts: { "7": { isActive: false }, "8": {} },
        deductions: {},
      }),
    );
    expect(JSON.parse(after)).toEqual({
      contributionAccounts: { "8": {} },
      deductions: {},
    });
  });
});
