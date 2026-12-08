/** Tax Buckets and an account whose owner isn't among the household's
 *  people: a read judges no age for it and names it; a basis save refuses.
 *  Foreign keys are switched off the SQLite way, so those cases run on SQLite. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema-sqlite";
import {
  adminSession,
  createTestCallerFor,
  seedPerformanceAccount,
  seedSnapshot,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";
import { taxBucketsRouter } from "@/server/routers/tax-buckets";

const createTestCaller = createTestCallerFor({
  taxBuckets: taxBucketsRouter,
});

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

const GONE_OWNER_REFUSAL =
  "The person chosen isn't among the household's people, so this account's Roth basis isn't saved. Choose one of the household's people.";
const basis = { contributionBasis: "1000", conversionBasis: "0" };

describe("Roth basis saves for an owner not among the people", () => {
  it("updateRothBasis and batchUpdateRothBasis refuse, naming why", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const id = seedPerformanceAccount(db, { accountType: "ira" });
      const entry = { performanceAccountId: id, ownerPersonId: 99, ...basis };
      await expect(caller.taxBuckets.updateRothBasis(entry)).rejects.toThrow(
        GONE_OWNER_REFUSAL,
      );
      await expect(
        caller.taxBuckets.batchUpdateRothBasis({
          entries: [{ ...entry, year: 2025 }],
        }),
      ).rejects.toThrow(GONE_OWNER_REFUSAL);
    } finally {
      cleanup();
    }
  });

  it.skipIf(ROUTERS_ON_POSTGRES)(
    "writes no row without foreign-key checks",
    async () => {
      const { caller, db, sqlite, cleanup } =
        await createTestCaller(adminSession);
      try {
        sqlite.pragma("foreign_keys = OFF");
        const id = seedPerformanceAccount(db, {
          accountType: "ira",
          ownerPersonId: 99,
        });
        await expect(
          caller.taxBuckets.updateRothBasis({
            performanceAccountId: id,
            ownerPersonId: 99,
            ...basis,
          }),
        ).rejects.toThrow(GONE_OWNER_REFUSAL);
        expect(db.select().from(schema.accountBasis).all()).toEqual([]);
      } finally {
        cleanup();
      }
    },
  );
});
