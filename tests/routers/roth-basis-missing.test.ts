/**
 * A Roth part holding money with no basis entered: its basis counts as $0, and both Tax Buckets
 * and the projection's setup notes name it. Invented household only.
 */
import "./setup-mocks";
import { describe, it, expect } from "vitest";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import {
  adminSession,
  createTestCallerFor,
  seedPerformanceAccount,
  seedPerson,
  seedSnapshot,
} from "./setup";
import { taxBucketsRouter } from "@/server/routers/tax-buckets";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { startingAccounts } from "@/server/services/projection/engine-payload/accounts";

const createTestCaller = createTestCallerFor({ taxBuckets: taxBucketsRouter });

const NOTE =
  "has no Roth basis entered, so its basis counts as $0 and early draws from it count as taxed, penalized earnings.";

describe("a Roth part with no basis entered", () => {
  it("Tax Buckets names it; a part with a basis is not named", async () => {
    const { caller, db, rawDb, cleanup } = await createTestCaller(adminSession);
    try {
      const personId = await seedPerson(db, "Sam", "1980-04-02");
      const roth = (institution: string) =>
        seedPerformanceAccount(db, {
          institution,
          accountType: "ira",
          ownerPersonId: personId,
          ownershipType: "individual",
        });
      const [noBasis, withBasis] = [roth("Vanguard"), roth("Schwab")];
      seedSnapshot(
        db,
        "2026-01-03",
        [noBasis, withBasis].map((performanceAccountId, i) => ({
          performanceAccountId,
          institution: ["Vanguard", "Schwab"][i],
          amount: "20000",
          taxType: "taxFree" as const,
          accountType: "ira",
          ownerPersonId: personId,
        })),
      );
      db.insert(sqliteSchema.accountBasis)
        .values({
          performanceAccountId: withBasis,
          ownerPersonId: personId,
          year: 2026,
          contributionBasis: "5000",
          conversionBasis: "0",
          latestConversionYear: null,
        })
        .run();

      const breakdown = await caller.taxBuckets.computeBreakdown();
      const name = (id: number) =>
        breakdown.accounts.find((a) => a.performanceAccountId === id)!
          .displayName;
      expect(breakdown.basisNotes).toEqual([
        expect.stringContaining(`${name(noBasis)} ${NOTE}`),
      ]);
      expect(breakdown.basisNotes[0]).not.toContain(name(withBasis));

      // The projection's starting accounts, on a Retirement Profile that sets nothing.
      const data = await fetchRetirementData(rawDb);
      const readFields = {
        rmdExcessTargetPerformanceAccountId: null,
        filingStatus: null,
        taxMultiplier: null,
      };
      // eslint-disable-next-line no-restricted-syntax -- a settings row that sets only what startingAccounts reads
      const settings = readFields as unknown as Parameters<
        typeof startingAccounts
      >[1]["settings"];
      const notes = startingAccounts(data, {
        settings,
        activeProfileId: null,
        opts: {},
        perPersonSettings: [],
        asOfDate: new Date("2026-03-01T12:00:00"),
      }).inputWarnings;
      expect(notes.filter((n) => n.includes(NOTE))).toHaveLength(1);
    } finally {
      cleanup();
    }
  });
});
