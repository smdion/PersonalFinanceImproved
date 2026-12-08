/** Performance's summary reads rows that name a gone row, as on a database
 *  without foreign-key checks: it leaves them out or shows no owner, names
 *  each in a note, and never throws. Foreign keys are switched off the SQLite
 *  way, so the case runs on SQLite only. */
import "./setup-mocks";
import { describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema-sqlite";
import {
  adminSession,
  createTestCallerFor,
  seedPerformanceAccount,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";
import { performanceRouter } from "@/server/routers/performance";

const createTestCaller = createTestCallerFor({
  performance: performanceRouter,
});

const row = (performanceAccountId: number, ownerPersonId: number | null) => ({
  year: 2025,
  performanceAccountId,
  ownerPersonId,
  institution: "Fidelity",
  accountLabel: `Row ${performanceAccountId}`,
  beginningBalance: "0",
  totalContributions: "0",
  yearlyGainLoss: "0",
  endingBalance: "1000",
  employerContributions: "0",
  fees: "0",
  distributions: "0",
  isActive: true,
  parentCategory: "Retirement",
});

describe("performance.computeSummary with rows naming a gone row", () => {
  it.skipIf(ROUTERS_ON_POSTGRES)(
    "leaves out a row whose account is gone, shows a gone owner as none, and names both",
    async () => {
      const { caller, db, sqlite, cleanup } =
        await createTestCaller(adminSession);
      try {
        sqlite.pragma("foreign_keys = OFF");
        const kept = seedPerformanceAccount(db, { ownerPersonId: 99 });
        db.insert(schema.accountPerformance)
          .values([row(kept, 99), row(4242, null)])
          .run();
        const summary = await caller.performance.computeSummary();
        expect(summary.accountRows.map((r) => r.performanceAccountId)).toEqual([
          kept,
        ]);
        expect(summary.accountRows[0]!.ownerName).toBeNull();
        expect(summary.masterAccounts[0]!.ownerName).toBeNull();
        expect(summary.notes).toEqual([
          expect.stringContaining('"Fidelity: Row 4242"'),
          expect.stringContaining("names an owner who isn't among"),
        ]);
      } finally {
        cleanup();
      }
    },
  );
});
