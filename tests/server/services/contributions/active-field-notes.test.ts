/** The projection names what a read of a Contribution Profile left out, for the active
 *  profile and for each one a "Changes by year" row switches to. */
import "../../../routers/setup-mocks";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerson,
} from "../../../routers/setup";
import { createTestCaller } from "../../../routers/setup-app";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { contributionProfileNotes } from "@/server/services/contributions/active-field-notes";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";

describe("contributionProfileNotes", () => {
  it("names an entry it can't read in a switched-to profile, with its fields", async () => {
    const { db, rawDb, cleanup } = await createTestCaller();
    try {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const personId = await seedPerson(db, "Alex");
      const jobId = seedJob(db, personId);
      const accountId = seedContributionAccount(db, { personId, jobId });
      const activeId = seedContributionProfile(db, { name: "Active" });
      const switchedId = seedContributionProfile(db, {
        name: "Later",
        contributionActiveFields: {
          contributionAccounts: {
            [accountId]: {
              contributionValue: "100",
              contributionMethod: "fixed_monthly",
              employerMatchType: "from_a_newer_ledgr",
            },
          },
          deductions: {},
        },
      });
      const switched = db
        .select()
        .from(sqliteSchema.contributionProfiles)
        .where(eq(sqliteSchema.contributionProfiles.id, switchedId))
        .get()!;
      const data = await fetchRetirementData(rawDb, {
        contributionProfileId: activeId,
      });

      const notes = contributionProfileNotes(
        data,
        new Map([[switchedId, switched as never]]),
      );

      expect(notes).toEqual([
        expect.stringMatching(
          /^The saved employer match type for .+ in Contribution Profile "Later" can't be read by this version of Ledgr, so .+'s own setting applies instead\./,
        ),
      ]);
    } finally {
      vi.restoreAllMocks();
      cleanup();
    }
  });
});
