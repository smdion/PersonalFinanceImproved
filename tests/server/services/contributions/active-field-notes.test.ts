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

  it("names a percent match whose cap is saved above 100% of pay, from the profile or the account", async () => {
    const { db, rawDb, cleanup } = await createTestCaller();
    try {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const personId = await seedPerson(db, "Alex");
      const jobId = seedJob(db, personId);
      const percentMatch = {
        contributionValue: "6",
        contributionMethod: "percent_of_salary",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "50",
      };
      const fromEntry = seedContributionAccount(db, { personId, jobId });
      const fromAccount = seedContributionAccount(db, {
        personId,
        jobId,
        accountType: "hsa",
        taxTreatment: "hsa",
        employerMatchType: "percent_of_contribution",
        employerMaxMatchPct: "4",
      });
      const fine = seedContributionAccount(db, {
        personId,
        jobId,
        accountType: "ira",
        taxTreatment: "tax_free",
      });
      const activeId = seedContributionProfile(db, {
        name: "Active",
        contributionActiveFields: {
          contributionAccounts: {
            [fromEntry]: { ...percentMatch, employerMaxMatchPct: 6 },
            [fromAccount]: {
              contributionValue: "100",
              contributionMethod: "fixed_monthly",
            },
            [fine]: { ...percentMatch, employerMaxMatchPct: "0.06" },
          },
          deductions: {},
        },
      });
      const data = await fetchRetirementData(rawDb, {
        contributionProfileId: activeId,
      });

      const notes = contributionProfileNotes(data, new Map());

      const capNote = (percent: string) =>
        expect.stringMatching(
          new RegExp(
            `^.+'s employer match cap in the Contribution Profile "Active" is saved as ${percent}%: it reads as no cap\\. Fix it on the Contributions page with that profile open\\.$`,
          ),
        );
      expect(notes).toEqual([capNote("600"), capNote("400")]);
      // Reading never rewrites the stored cap.
      const stored = db
        .select()
        .from(sqliteSchema.contributionAccounts)
        .where(eq(sqliteSchema.contributionAccounts.id, fromAccount))
        .get()!;
      expect(Number(stored.employerMaxMatchPct)).toBe(4);
    } finally {
      vi.restoreAllMocks();
      cleanup();
    }
  });
});
