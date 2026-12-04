/** Tax Buckets reads an account whose owner isn't among the household's
 *  people, as on a database without foreign-key checks: it judges no age for
 *  it and names it in a note. Foreign keys are switched off the SQLite way,
 *  so the case runs on SQLite only. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import {
  adminSession,
  createTestCaller,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";

describe("taxBuckets.computeBreakdown with an owner not among the people", () => {
  it.skipIf(ROUTERS_ON_POSTGRES)(
    "gives the account no access slices and names it",
    async () => {
      const { caller, db, sqlite, cleanup } =
        await createTestCaller(adminSession);
      try {
        sqlite.pragma("foreign_keys = OFF");
        const id = seedPerformanceAccount(db, {
          ownerPersonId: 99,
          displayName: "Old 401k",
        });
        seedSnapshot(db, "2025-01-15", [
          { performanceAccountId: id, amount: "50000", ownerPersonId: 99 },
        ]);
        const breakdown = await caller.taxBuckets.computeBreakdown();
        expect(breakdown.accounts).toMatchObject([
          {
            balance: 50000,
            slices: [],
            ruleOf55: null,
            ageThresholdStatus: null,
          },
        ]);
        expect(breakdown.ownerNotes).toEqual([
          `Account "Old 401k" names an owner who isn't among the household's people, so no person's figures count it. Set its owner.`,
        ]);
      } finally {
        cleanup();
      }
    },
  );
});
