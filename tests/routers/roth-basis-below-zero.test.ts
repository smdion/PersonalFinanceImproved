/**
 * A Roth basis figure below zero that an install already holds (saves refuse
 * one now): a restore keeps it as stored, Tax Buckets reads it as 0 and
 * names it, and a save that doesn't enter it leaves it as stored.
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
import { versionRouter } from "@/server/routers/version";

const createTestCaller = createTestCallerFor({
  taxBuckets: taxBucketsRouter,
  version: versionRouter,
});

describe("a stored Roth basis below zero", () => {
  it("a restore keeps it, and Tax Buckets reads it as 0 with the stored figure named", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const personId = await seedPerson(db, "Sam", "1976-04-02");
      const acctId = seedPerformanceAccount(db, {
        institution: "Vanguard",
        accountType: "ira",
        ownerPersonId: personId,
        ownershipType: "individual",
      });
      seedSnapshot(db, "2026-01-03", [
        {
          performanceAccountId: acctId,
          amount: "20000",
          taxType: "taxFree",
          accountType: "ira",
          ownerPersonId: personId,
        },
      ]);
      // As an older version saved it.
      db.insert(sqliteSchema.accountBasis)
        .values({
          performanceAccountId: acctId,
          ownerPersonId: personId,
          year: 2026,
          contributionBasis: "-500",
          conversionBasis: "3000",
          latestConversionYear: 2024,
        })
        .run();
      const version = await caller.version.create({ name: "older install" });
      db.delete(sqliteSchema.accountBasis).run();

      await caller.version.restore({ id: version.id });

      const breakdown = await caller.taxBuckets.computeBreakdown();
      const entry = breakdown.accounts.find(
        (a) => a.performanceAccountId === acctId,
      )!;
      expect(entry.rothBasisMeta).toMatchObject({
        contributionBasis: 0,
        conversionBasis: 3000,
        belowZero: { contributionBasis: -500 },
      });
      expect(entry.slices.map((s) => [s.label, s.amount])).toEqual([
        ["Contribution basis", 0],
        ["Conversion basis", 3000],
        ["Growth", 17_000],
      ]);
    } finally {
      cleanup();
    }
  });

  // A save writes only the figures the user entered: a stored figure below
  // zero the user didn't touch stays as stored.
  describe("a save", () => {
    async function household() {
      const harness = await createTestCaller(adminSession);
      const personId = await seedPerson(harness.db, "Sam", "1976-04-02");
      const account = (institution: string) =>
        seedPerformanceAccount(harness.db, {
          institution,
          accountType: "ira",
          ownerPersonId: personId,
          ownershipType: "individual",
        });
      const stored = (performanceAccountId: number, contribution: string) =>
        harness.db
          .insert(sqliteSchema.accountBasis)
          .values({
            performanceAccountId,
            ownerPersonId: personId,
            year: 2026,
            contributionBasis: contribution,
            conversionBasis: "3000",
            latestConversionYear: 2024,
            isSeeded: true,
          })
          .run();
      const rowOf = (performanceAccountId: number) =>
        harness.db
          .select()
          .from(sqliteSchema.accountBasis)
          .all()
          .find((r) => r.performanceAccountId === performanceAccountId)!;
      return { ...harness, personId, account, stored, rowOf };
    }

    it("of the conversion basis alone leaves a stored contribution basis below zero as stored", async () => {
      const h = await household();
      try {
        const acctId = h.account("Vanguard");
        h.stored(acctId, "-500");
        await h.caller.taxBuckets.updateRothBasis({
          performanceAccountId: acctId,
          ownerPersonId: h.personId,
          year: 2026,
          conversionBasis: "3500",
        });
        const row = h.rowOf(acctId);
        expect(Number(row.contributionBasis)).toBe(-500);
        expect(Number(row.conversionBasis)).toBe(3500);
        expect(row.latestConversionYear).toBe(2024);
        expect(row.isSeeded).toBe(false);
      } finally {
        h.cleanup();
      }
    });

    it("of a row not stored yet needs both figures", async () => {
      const h = await household();
      try {
        const acctId = h.account("Vanguard");
        await expect(
          h.caller.taxBuckets.updateRothBasis({
            performanceAccountId: acctId,
            ownerPersonId: h.personId,
            year: 2026,
            contributionBasis: "100",
          }),
        ).rejects.toThrow(/needs both/);
        expect(h.db.select().from(sqliteSchema.accountBasis).all()).toEqual([]);
      } finally {
        h.cleanup();
      }
    });

    it("of the same new row twice at once both succeed, as one row", async () => {
      const h = await household();
      try {
        const acctId = h.account("Vanguard");
        const save = (contributionBasis: string) =>
          h.caller.taxBuckets.updateRothBasis({
            performanceAccountId: acctId,
            ownerPersonId: h.personId,
            year: 2026,
            contributionBasis,
            conversionBasis: "0",
          });
        await Promise.all([save("100"), save("200")]);
        const rows = h.db.select().from(sqliteSchema.accountBasis).all();
        expect(rows).toHaveLength(1);
        expect(["100", "200"]).toContain(
          String(Number(rows[0]!.contributionBasis)),
        );
      } finally {
        h.cleanup();
      }
    });

    it("of all rows writes the changed row and leaves an entry with nothing entered as stored", async () => {
      const h = await household();
      try {
        const changed = h.account("Vanguard");
        const untouched = h.account("Fidelity");
        h.stored(changed, "1000");
        h.stored(untouched, "-500");
        await h.caller.taxBuckets.batchUpdateRothBasis({
          entries: [
            {
              performanceAccountId: changed,
              ownerPersonId: h.personId,
              year: 2026,
              contributionBasis: "1200",
            },
            {
              performanceAccountId: untouched,
              ownerPersonId: h.personId,
              year: 2026,
            },
          ],
        });
        expect(Number(h.rowOf(changed).contributionBasis)).toBe(1200);
        expect(Number(h.rowOf(changed).conversionBasis)).toBe(3000);
        const kept = h.rowOf(untouched);
        expect([Number(kept.contributionBasis), kept.isSeeded]).toEqual([
          -500,
          true,
        ]);
      } finally {
        h.cleanup();
      }
    });
  });
});
