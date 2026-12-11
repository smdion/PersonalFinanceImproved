/**
 * Retirement router CRUD integration tests.
 *
 * Tests CRUD operations for:
 *   - retirement.retirementSettings (list / upsert)
 *   - retirement.retirementSalaryOverrides (list / create / update / delete)
 *   - retirement.retirementBudgetOverrides (list / create / update / delete)
 *   - retirement.returnRates (list / upsert / delete)
 *
 * Moved from routers/settings/retirement.ts to routers/retirement.ts
 * (page-ownership rule, DESIGN.md's "Settings Belong on Their Pages") —
 * this file moved alongside it.
 */
import "./setup-mocks";
import type { AccountCategory } from "@/lib/config/account-types";
import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import {
  createTestCallerFor,
  seedPerformanceAccount,
  seedPerson,
  seedRetirementProfile,
  viewerSession,
  adminSession,
} from "./setup";
import { budgetRouter } from "@/server/routers/budget";
import { performanceRouter } from "@/server/routers/performance";
import { retirementRouter } from "@/server/routers/retirement";
import { settingsRouter } from "@/server/routers/settings";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  performance: performanceRouter,
  retirement: retirementRouter,
  settings: settingsRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

// ---------------------------------------------------------------------------
// RETIREMENT SETTINGS
// ---------------------------------------------------------------------------

describe("retirement.retirementSettings", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db);
  });

  afterAll(() => cleanup());

  const baseSettings = () => ({
    personId: personId,
    retirementAge: 65,
    endAge: 95,
    returnAfterRetirement: "0.04",
    annualInflation: "0.03",
    salaryAnnualIncrease: "0.03",
  });

  describe("list", () => {
    it("returns empty array initially", async () => {
      const rows = await caller.retirement.retirementSettings.list();
      expect(Array.isArray(rows)).toBe(true);
      expect(rows).toHaveLength(0);
    });
  });

  describe("upsert (insert)", () => {
    it("inserts retirement settings for a person", async () => {
      const result =
        await caller.retirement.retirementSettings.upsert(baseSettings());
      expect(result).toBeDefined();
      expect(result!.personId).toBe(personId);
      expect(result!.retirementAge).toBe(65);
      expect(result!.endAge).toBe(95);
      // No size sent: the household's one person, not the column's 2.
      expect(result!.householdSize).toBe(1);
    });

    it("list returns the inserted settings", async () => {
      const rows = await caller.retirement.retirementSettings.list();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.personId).toBe(personId);
    });
  });

  describe("upsert (update)", () => {
    it("updates existing settings for the same person", async () => {
      const result = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        retirementAge: 60,
        endAge: 90,
        withdrawalRate: "0.035",
      });
      expect(result!.retirementAge).toBe(60);
      expect(result!.endAge).toBe(90);
      expect(result!.withdrawalRate).toBe("0.035");
    });

    it("still only one row after update", async () => {
      const rows = await caller.retirement.retirementSettings.list();
      expect(rows).toHaveLength(1);
    });
  });

  describe("the inflation rate's range", () => {
    it("refuses a rate outside -10% to 20%, and an edit that leaves it out keeps a stored one", async () => {
      for (const annualInflation of ["0.25", "-0.11"])
        await expect(
          caller.retirement.retirementSettings.upsert({
            ...baseSettings(),
            annualInflation,
          }),
        ).rejects.toThrow(/Must be from -10% to 20%/);
      // A row stored out of range (an older install) still takes other edits.
      await db
        .update(sqliteSchema.retirementSettings)
        .set({ annualInflation: "0.3" })
        .where(eq(sqliteSchema.retirementSettings.personId, personId));
      const { annualInflation: _omitted, ...withoutRate } = baseSettings();
      const saved = await caller.retirement.retirementSettings.upsert({
        ...withoutRate,
        withdrawalRate: "0.04",
      });
      expect(saved!.annualInflation).toBe("0.3");
      expect(saved!.withdrawalRate).toBe("0.04");
      await caller.retirement.retirementSettings.upsert(baseSettings());
    });

    it("refuses a new row with no rate", async () => {
      const otherPersonId = await seedPerson(db, "Sam");
      const { annualInflation: _omitted, ...withoutRate } = baseSettings();
      await expect(
        caller.retirement.retirementSettings.upsert({
          ...withoutRate,
          personId: otherPersonId,
        }),
      ).rejects.toThrow(/inflation rate/);
      // Other tests count this person's rows: none was written.
      await db
        .delete(sqliteSchema.people)
        .where(eq(sqliteSchema.people.id, otherPersonId));
    });
  });

  describe("a save sends only its edit", () => {
    it("an edit that leaves the stored fields out keeps them, even outside their save range", async () => {
      await caller.retirement.retirementSettings.upsert(baseSettings());
      // An older install's row, each value outside what a save takes now.
      await db
        .update(sqliteSchema.retirementSettings)
        .set({ retirementAge: 15, endAge: 130 })
        .where(eq(sqliteSchema.retirementSettings.personId, personId));
      const saved = await caller.retirement.retirementSettings.upsert({
        personId,
        withdrawalRate: "0.05",
      });
      expect(saved).toMatchObject({
        retirementAge: 15,
        endAge: 130,
        returnAfterRetirement: "0.04",
        annualInflation: "0.03",
        withdrawalRate: "0.05",
      });
      await caller.retirement.retirementSettings.upsert(baseSettings());
    });

    it("a new row names every field it needs and is refused without them", async () => {
      const otherPersonId = await seedPerson(db, "Sam");
      await expect(
        caller.retirement.retirementSettings.upsert({
          personId: otherPersonId,
          annualInflation: "0.03",
        }),
      ).rejects.toThrow(/retirement age, end age and return after retirement/);
      // Other tests count this person's rows: none was written.
      await db
        .delete(sqliteSchema.people)
        .where(eq(sqliteSchema.people.id, otherPersonId));
    });
  });

  describe("where unspent RMD money goes", () => {
    it("takes an active Retirement brokerage and refuses anything else", async () => {
      const brokerage = (parentCategory: string) =>
        seedPerformanceAccount(db, {
          accountLabel: `${parentCategory} brokerage`,
          accountType: "brokerage",
          parentCategory,
        });
      const retirementBrokerage = brokerage("Retirement");
      const saved = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        rmdExcessTargetPerformanceAccountId: retirementBrokerage,
      });
      expect(saved!.rmdExcessTargetPerformanceAccountId).toBe(
        retirementBrokerage,
      );
      for (const id of [
        brokerage("Portfolio"),
        seedPerformanceAccount(db),
        99999,
      ])
        await expect(
          caller.retirement.retirementSettings.upsert({
            ...baseSettings(),
            rmdExcessTargetPerformanceAccountId: id,
          }),
        ).rejects.toThrow(/active Retirement brokerage/);
      // Back to the default spread.
      const cleared = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        rmdExcessTargetPerformanceAccountId: null,
      });
      expect(cleared!.rmdExcessTargetPerformanceAccountId).toBeNull();
    });
  });

  describe("the unspent-RMD account when its account changes", () => {
    const update = (id: number, over: Record<string, unknown> = {}) =>
      caller.performance.performanceAccounts.update({
        id,
        institution: "Fidelity",
        accountType: "brokerage",
        ownershipType: "joint",
        parentCategory: "Retirement",
        isActive: true,
        displayOrder: 0,
        ...over,
      });
    const picked = async () =>
      (await caller.retirement.retirementSettings.list())[0]!
        .rmdExcessTargetPerformanceAccountId;
    const pick = async (id: number) =>
      caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        rmdExcessTargetPerformanceAccountId: id,
      });

    it("an unrelated edit keeps it; deactivating or moving it to Portfolio clears it", async () => {
      const id = seedPerformanceAccount(db, {
        accountLabel: "Changing brokerage",
        accountType: "brokerage",
        parentCategory: "Retirement",
      });
      await pick(id);
      await update(id, { label: "Renamed" });
      expect(await picked()).toBe(id);

      await update(id, { parentCategory: "Portfolio" });
      expect(await picked()).toBeNull();

      await update(id);
      await pick(id);
      await update(id, { isActive: false });
      expect(await picked()).toBeNull();
    });
  });

  describe("upsert with optional fields", () => {
    it("accepts all optional fields", async () => {
      const result = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        postRetirementInflation: "0.025",
        salaryCap: "200000",
        withdrawalRate: "0.04",
        taxMultiplier: "1.25",
        grossUpForTaxes: true,
        socialSecurityMonthly: "2500",
        ssStartAge: 67,
        filingStatus: "MFJ",
      });
      expect(result!.postRetirementInflation).toBe("0.025");
      expect(result!.salaryCap).toBe("200000");
      expect(result!.socialSecurityMonthly).toBe("2500");
      expect(result!.ssStartAge).toBe(67);
    });

    it("round-trips a persisted withdrawalOrder / withdrawalSplits and can clear them to null", async () => {
      const order: AccountCategory[] = [
        "brokerage",
        "401k",
        "403b",
        "ira",
        "hsa",
      ];
      const splits = {
        "401k": 0.4,
        "403b": 0,
        ira: 0.2,
        hsa: 0.1,
        brokerage: 0.3,
      };
      const saved = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalOrder: order,
        withdrawalSplits: splits,
      });
      expect(saved!.withdrawalOrder).toEqual(order);
      expect(saved!.withdrawalSplits).toEqual(splits);

      const cleared = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalOrder: null,
        withdrawalSplits: null,
      });
      expect(cleared!.withdrawalOrder).toBeNull();
      expect(cleared!.withdrawalSplits).toBeNull();
    });

    it("rejects a withdrawalOrder with a duplicated category", async () => {
      await expect(
        caller.retirement.retirementSettings.upsert({
          ...baseSettings(),
          withdrawalOrder: ["401k", "403b", "ira", "brokerage", "brokerage"],
        }),
      ).rejects.toThrow();
    });

    it("accepts a partial withdrawalOrder (engine backfills the rest at read time)", async () => {
      const saved = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalOrder: ["brokerage", "401k"],
      });
      expect(saved!.withdrawalOrder).toEqual(["brokerage", "401k"]);
    });

    it("a save keeps the stored order's and splits' entries for types this version doesn't know; a reset drops them", async () => {
      // A newer Ledgr's type, from a downgrade: the Taxes section reads
      // and saves the known-only order and splits.
      db.update(sqliteSchema.retirementSettings)
        .set({
          withdrawalOrder: ["solo401k", "401k", "ira", "brokerage", "hsa"],
          withdrawalSplits: { solo401k: 0.2, "401k": 0.8 },
        })
        .where(eq(sqliteSchema.retirementSettings.personId, personId))
        .run();
      const saved = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalOrder: ["ira", "401k", "brokerage", "hsa"],
        withdrawalSplits: { "401k": 0.5, ira: 0.5 },
      });
      expect(saved!.withdrawalOrder).toEqual([
        "solo401k",
        "ira",
        "401k",
        "brokerage",
        "hsa",
      ]);
      expect(saved!.withdrawalSplits).toMatchObject({
        solo401k: 0.2,
        "401k": 0.5,
        ira: 0.5,
      });

      // A save that leaves the order out keeps it as stored.
      const untouched = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalSplits: { "401k": 1 },
      });
      expect(untouched!.withdrawalOrder).toEqual(saved!.withdrawalOrder);
      expect(untouched!.withdrawalSplits).toMatchObject({
        solo401k: 0.2,
        "401k": 1,
      });

      // A known type the save leaves out stays out; only unknown ones return.
      const narrowed = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalOrder: ["ira", "brokerage"],
        withdrawalSplits: { ira: 1 },
      });
      expect(narrowed!.withdrawalOrder).toEqual([
        "solo401k",
        "ira",
        "brokerage",
      ]);
      expect(narrowed!.withdrawalSplits).toMatchObject({
        solo401k: 0.2,
        "401k": 0,
        ira: 1,
      });

      const reset = await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        withdrawalOrder: null,
        withdrawalSplits: null,
      });
      expect(reset!.withdrawalOrder).toBeNull();
      expect(reset!.withdrawalSplits).toBeNull();
    });

    it("a known-only save over a known-only stored row stores exactly what it sends", async () => {
      const send = {
        ...baseSettings(),
        withdrawalOrder: ["401k", "ira", "brokerage"] as AccountCategory[],
        withdrawalSplits: { "401k": 0.6, ira: 0.4 },
      };
      const first = await caller.retirement.retirementSettings.upsert(send);
      const again = await caller.retirement.retirementSettings.upsert({
        ...send,
        withdrawalOrder: ["ira", "401k"],
      });
      expect(again!.withdrawalOrder).toStrictEqual(["ira", "401k"]);
      expect(again!.withdrawalSplits).toStrictEqual(first!.withdrawalSplits);
      expect(Object.keys(again!.withdrawalSplits!).sort()).toEqual(
        Object.keys(first!.withdrawalSplits!).sort(),
      );
    });
  });

  // Regression: "Projection Through" is ONE household control (sections/timeline.tsx)
  // but retirement_settings is per-person and the engine reads
  // Math.max(...perPersonSettings.map(p => p.endAge)) (build-engine-payload.ts:380).
  // Writing only the caller's row let a two-person household save endAge 90
  // against a sibling row still holding 95, so max() stayed 95 and the
  // projection silently ignored the edit.
  describe("household field fan-out", () => {
    let secondPersonId: number;

    it("propagates endAge to every person's row, not just the caller's", async () => {
      secondPersonId = await seedPerson(db);
      await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        personId: secondPersonId,
        endAge: 95,
      });

      // Edit "Projection Through" as the FIRST person — the household control.
      await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        endAge: 90,
      });

      const rows = await caller.retirement.retirementSettings.list();
      expect(rows.length).toBeGreaterThanOrEqual(2);
      // Every row agrees, so the engine's max() reflects the edit.
      expect(rows.map((r) => r.endAge)).toEqual(rows.map(() => 90));
      expect(Math.max(...rows.map((r) => r.endAge))).toBe(90);
    });

    it("does NOT fan out salaryAnnualIncrease — it is genuinely per-person", async () => {
      // build-engine-payload.ts:1020-1025 reads this per person, and its
      // docblock records that applying the primary's rate to everyone
      // "silently produced the wrong number". Fanning it out would
      // re-introduce an already-fixed bug.
      await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        personId: secondPersonId,
        endAge: 90,
        salaryAnnualIncrease: "0.07",
      });
      await caller.retirement.retirementSettings.upsert({
        ...baseSettings(),
        endAge: 90,
        salaryAnnualIncrease: "0.02",
      });

      const rows = await caller.retirement.retirementProfilePeople.list();
      const byPerson = new Map(
        rows.map((r) => [r.personId, r.salaryAnnualIncrease]),
      );
      expect(byPerson.get(personId)).toBe("0.02");
      expect(byPerson.get(secondPersonId)).toBe("0.07");
    });
  });

  describe("ACA household size on a new row", () => {
    it("counts the household's people unless a size is sent, and an update keeps it", async () => {
      const ctx = await createTestCaller(adminSession);
      try {
        const a = await seedPerson(ctx.db);
        const b = await seedPerson(ctx.db);
        const row = (p: number) => ({ ...baseSettings(), personId: p });
        const save = ctx.caller.retirement.retirementSettings.upsert;
        expect((await save(row(a)))!.householdSize).toBe(2);
        expect(
          (await save({ ...row(b), householdSize: 4 }))!.householdSize,
        ).toBe(4);
        expect(
          (await save({ ...row(a), retirementAge: 60 }))!.householdSize,
        ).toBe(2);
      } finally {
        ctx.cleanup();
      }
    });

    it("one person filing HOH saves a family of two", async () => {
      const ctx = await createTestCaller(adminSession);
      try {
        const a = await seedPerson(ctx.db);
        const saved = await ctx.caller.retirement.retirementSettings.upsert({
          ...baseSettings(),
          personId: a,
          filingStatus: "HOH",
        });
        expect(saved!.householdSize).toBe(2);
      } finally {
        ctx.cleanup();
      }
    });
  });

  describe("auth", () => {
    it("viewer can list retirement settings", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        const rows = await viewerCaller.retirement.retirementSettings.list();
        expect(Array.isArray(rows)).toBe(true);
      } finally {
        vc();
      }
    });

    it("viewer cannot upsert retirement settings", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        await expect(
          viewerCaller.retirement.retirementSettings.upsert(baseSettings()),
        ).rejects.toThrow();
      } finally {
        vc();
      }
    });
  });
});

// ---------------------------------------------------------------------------
// RETIREMENT SALARY OVERRIDES
// ---------------------------------------------------------------------------

describe("retirement.retirementSalaryOverrides", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let cleanup: () => void;
  let personId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db);
  });

  afterAll(() => cleanup());

  describe("CRUD", () => {
    let overrideId: number;

    it("list is empty initially", async () => {
      const rows = await caller.retirement.retirementSalaryOverrides.list();
      expect(rows).toHaveLength(0);
    });

    it("creates a salary override", async () => {
      const created = await caller.retirement.retirementSalaryOverrides.create({
        personId,
        projectionYear: 2030,
        overrideSalary: "150000",
        notes: "Promotion expected",
      });
      expect(created).toBeDefined();
      expect(created!.projectionYear).toBe(2030);
      expect(created!.overrideSalary).toBe("150000");
      expect(created!.createdBy).toContain("Test Admin");
      overrideId = created!.id;
    });

    it("creates a second override for a different year", async () => {
      await caller.retirement.retirementSalaryOverrides.create({
        personId,
        projectionYear: 2035,
        overrideSalary: "180000",
      });
      const rows = await caller.retirement.retirementSalaryOverrides.list();
      expect(rows.length).toBe(2);
    });

    it("list returns overrides ordered by projectionYear", async () => {
      const rows = await caller.retirement.retirementSalaryOverrides.list();
      expect(rows[0]!.projectionYear).toBeLessThanOrEqual(
        rows[1]!.projectionYear,
      );
    });

    it("updates a salary override", async () => {
      const updated = await caller.retirement.retirementSalaryOverrides.update({
        id: overrideId,
        personId,
        projectionYear: 2030,
        overrideSalary: "160000",
        notes: "Revised promotion",
      });
      expect(updated!.overrideSalary).toBe("160000");
      expect(updated!.updatedBy).toContain("Test Admin");
    });

    it("deletes a salary override", async () => {
      await caller.retirement.retirementSalaryOverrides.delete({
        id: overrideId,
      });
      const rows = await caller.retirement.retirementSalaryOverrides.list();
      expect(rows.every((r) => r.id !== overrideId)).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// RETIREMENT BUDGET OVERRIDES
// ---------------------------------------------------------------------------

describe("retirement.retirementBudgetOverrides", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    await seedPerson(db);
    profileId = await seedRetirementProfile(db);
  });

  afterAll(() => cleanup());

  describe("CRUD", () => {
    let overrideId: number;

    it("list is empty initially", async () => {
      const rows = await caller.retirement.retirementBudgetOverrides.list();
      expect(rows).toHaveLength(0);
    });

    it("creates a budget change on the Retirement Profile", async () => {
      const created = await caller.retirement.retirementBudgetOverrides.create({
        profileId,
        projectionYear: 2032,
        overrideMonthlyBudget: "5000",
        notes: "Lower spending after mortgage paid off",
      });
      expect(created).toBeDefined();
      expect(created!.overrideMonthlyBudget).toBe("5000");
      expect(created!.createdBy).toContain("Test Admin");
      overrideId = created!.id;
    });

    it("list returns created overrides", async () => {
      const rows = await caller.retirement.retirementBudgetOverrides.list();
      expect(rows.length).toBe(1);
    });

    it("updates a budget override", async () => {
      const updated = await caller.retirement.retirementBudgetOverrides.update({
        id: overrideId,
        projectionYear: 2032,
        overrideMonthlyBudget: "4500",
        notes: "Revised estimate",
      });
      expect(updated!.overrideMonthlyBudget).toBe("4500");
      expect(updated!.updatedBy).toContain("Test Admin");
    });

    it("deletes a budget override", async () => {
      await caller.retirement.retirementBudgetOverrides.delete({
        id: overrideId,
      });
      const rows = await caller.retirement.retirementBudgetOverrides.list();
      expect(rows).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
// RETIREMENT SCENARIOS
// ---------------------------------------------------------------------------

// retirement.retirementScenarios CRUD tests removed alongside the router
// (Retirement Profiles step B, 2026-08-30). The router had no UI callers and
// wrote columns the engine no longer reads; the four distribution tax rates
// it carried are now on retirement_settings. The table itself survives only
// for the relocation comparison's withdrawal_rate read.

// ---------------------------------------------------------------------------
// RETURN RATES
// ---------------------------------------------------------------------------

describe("retirement.returnRates", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  describe("CRUD", () => {
    it("list is empty initially", async () => {
      const rows = await caller.retirement.returnRates.list();
      expect(rows).toHaveLength(0);
    });

    it("upsert inserts a new return rate", async () => {
      const result = await caller.retirement.returnRates.upsert({
        age: 30,
        rateOfReturn: "0.08",
      });
      expect(result).toBeDefined();
      expect(result!.age).toBe(30);
      expect(result!.rateOfReturn).toBe("0.08");
    });

    it("upsert inserts a second rate for a different age", async () => {
      await caller.retirement.returnRates.upsert({
        age: 60,
        rateOfReturn: "0.05",
      });
      const rows = await caller.retirement.returnRates.list();
      expect(rows.length).toBe(2);
    });

    it("list returns rates ordered by age", async () => {
      const rows = await caller.retirement.returnRates.list();
      expect(rows[0]!.age).toBeLessThan(rows[1]!.age);
    });

    it("upsert updates an existing rate for the same age", async () => {
      const result = await caller.retirement.returnRates.upsert({
        age: 30,
        rateOfReturn: "0.07",
      });
      expect(result!.rateOfReturn).toBe("0.07");

      // Still only two rows
      const rows = await caller.retirement.returnRates.list();
      expect(rows.length).toBe(2);
    });

    it("deletes a return rate by id", async () => {
      const rows = await caller.retirement.returnRates.list();
      const target = rows.find((r) => r.age === 60)!;
      await caller.retirement.returnRates.delete({ id: target.id });
      const afterRows = await caller.retirement.returnRates.list();
      expect(afterRows.length).toBe(1);
      expect(afterRows[0]!.age).toBe(30);
    });

    it("collapses a breakpoint that repeats the previous rate", async () => {
      // 30 → 7%; adding 40 at 7% changes nothing, so it isn't kept.
      await caller.retirement.returnRates.upsert({
        age: 40,
        rateOfReturn: "0.07",
      });
      expect(
        (await caller.retirement.returnRates.list()).map((r) => r.age),
      ).toEqual([30]);
    });

    it("collapses the rows a change makes equal", async () => {
      await caller.retirement.returnRates.upsert({
        age: 50,
        rateOfReturn: "0.06",
      });
      await caller.retirement.returnRates.upsert({
        age: 60,
        rateOfReturn: "0.05",
      });
      // 60 → 6% makes it repeat 50's rate.
      await caller.retirement.returnRates.upsert({
        age: 60,
        rateOfReturn: "0.06",
      });
      expect(
        (await caller.retirement.returnRates.list()).map((r) => r.age),
      ).toEqual([30, 50]);
      // Deleting 50 leaves nothing to merge; 30 stays the only row.
      const fifty = (await caller.retirement.returnRates.list()).find(
        (r) => r.age === 50,
      )!;
      await caller.retirement.returnRates.delete({ id: fifty.id });
      expect(
        (await caller.retirement.returnRates.list()).map((r) => r.age),
      ).toEqual([30]);
    });
  });

  describe("auth", () => {
    it("viewer can list return rates", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        const rows = await viewerCaller.retirement.returnRates.list();
        expect(Array.isArray(rows)).toBe(true);
      } finally {
        vc();
      }
    });

    it("viewer cannot upsert return rates", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        await expect(
          viewerCaller.retirement.returnRates.upsert({
            age: 40,
            rateOfReturn: "0.06",
          }),
        ).rejects.toThrow();
      } finally {
        vc();
      }
    });
  });
});

// ---------------------------------------------------------------------------
// RETIREMENT PROFILES (multiple profiles + the Plan field).
//
// A household's first profile ("Current Retirement") comes from its first
// retirement settings save (adoptFirstRetirementProfile). There is no bare
// `create` on this router -- `duplicate` is the only way to add more.
// ---------------------------------------------------------------------------

describe("retirement.retirementProfiles", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: Awaited<ReturnType<typeof createTestCaller>>["db"];
  let cleanup: () => void;
  let personA: number;
  let personB: number;
  let firstProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    personA = await seedPerson(ctx.db, "Person A");
    personB = await seedPerson(ctx.db, "Person B");

    await caller.retirement.retirementSettings.upsert({
      personId: personA,
      retirementAge: 65,
      endAge: 95,
      returnAfterRetirement: "0.06",
      annualInflation: "0.03",
      salaryAnnualIncrease: "0.03",
    });
    await caller.retirement.retirementSettings.upsert({
      personId: personB,
      retirementAge: 62,
      endAge: 90,
      returnAfterRetirement: "0.06",
      annualInflation: "0.03",
      salaryAnnualIncrease: "0.02",
    });

    // The first save made the first profile, with a row per person.
    const [first] = await caller.retirement.retirementProfiles.list();
    firstProfileId = first!.id;
    await caller.retirement.retirementProfilePeople.upsertPerson({
      profileId: firstProfileId,
      personId: personA,
      ssStartAge: 67,
    });
    await caller.retirement.retirementProfilePeople.upsertPerson({
      profileId: firstProfileId,
      personId: personB,
      retirementAge: 62,
      endAge: 90,
      ssStartAge: 65,
    });
  });

  afterAll(() => cleanup());

  it("list returns the first profile", async () => {
    const rows = await caller.retirement.retirementProfiles.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Current Retirement");
    expect(rows[0]!.id).toBe(firstProfileId);
  });

  it("duplicate refuses a source profile that doesn't exist", async () => {
    await expect(
      caller.retirement.retirementProfiles.duplicate({
        sourceProfileId: 999,
        name: "Won't work",
      }),
    ).rejects.toThrow();
  });

  let secondProfileId: number;

  it("duplicate creates a second profile", async () => {
    const created = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: firstProfileId,
      name: "Retire Early",
      description: "What if we both stop at 60?",
    });
    expect(created).toBeDefined();
    expect(created!.name).toBe("Retire Early");
    secondProfileId = created!.id;

    const rows = await caller.retirement.retirementProfiles.list();
    expect(rows).toHaveLength(2);
  });

  it("duplicate clones EACH person's own retirement_settings row, not the primary's row fanned out to everyone", async () => {
    // personA has retirementAge 65, personB has 62 -- they DISAGREE on this
    // per-person field. `duplicate` used to source every new row from the
    // primary's (personA's) row alone, silently overwriting personB's 62
    // with 65 on every profile duplication -- the real cross-person leak
    // an ultra code review caught (findings that looked similar elsewhere
    // in build-engine-payload.ts turned out to already be correctly
    // profile-scoped; this one wasn't). Each person's new row must keep
    // their OWN values.
    const settings = await caller.retirement.retirementSettings.list();
    const newRows = settings.filter((s) => s.profileId === secondProfileId);
    expect(newRows).toHaveLength(2);
    expect(newRows.find((r) => r.personId === personA)!.retirementAge).toBe(65);
    expect(newRows.find((r) => r.personId === personB)!.retirementAge).toBe(62);
  });

  it("duplicate creates a retirement_profile_people row for every person (completeness invariant), each sourced from their own source row", async () => {
    const rows = await caller.retirement.retirementProfilePeople.list();
    const newRows = rows.filter((r) => r.profileId === secondProfileId);
    expect(newRows).toHaveLength(2);
    // personA's row keeps its own retirementAge/ssStartAge; personB's row
    // keeps ITS own (62/65), not personA's (65/67) fanned out to both.
    const newA = newRows.find((r) => r.personId === personA)!;
    const newB = newRows.find((r) => r.personId === personB)!;
    expect(newA.retirementAge).toBe(65);
    expect(newA.ssStartAge).toBe(67);
    expect(newB.retirementAge).toBe(62);
    expect(newB.ssStartAge).toBe(65);
    expect(new Set(newRows.map((r) => r.personId))).toEqual(
      new Set([personA, personB]),
    );
  });

  // Regression: retirementSettings.upsert / retirementProfilePeople.upsertPerson
  // used to scope their writes by personId ALONE. Once a person can hold one
  // row per profile (this describe block: personA/personB each have a row in
  // BOTH firstProfileId and secondProfileId), an edit to one profile matched
  // and silently overwrote every profile's row for that person (found
  // 2026-08-30, phase 4 of the Retirement Profiles migration).
  describe("profile-scoped writes", () => {
    it("retirementSettings.upsert only touches the targeted profile's row", async () => {
      const before = await caller.retirement.retirementSettings.list();
      const firstRow = before.find(
        (s) => s.personId === personA && s.profileId === firstProfileId,
      )!;
      const secondRow = before.find(
        (s) => s.personId === personA && s.profileId === secondProfileId,
      )!;
      expect(firstRow.annualInflation).toBe(secondRow.annualInflation);

      await caller.retirement.retirementSettings.upsert({
        personId: personA,
        profileId: firstProfileId,
        retirementAge: firstRow.retirementAge,
        endAge: firstRow.endAge,
        returnAfterRetirement: firstRow.returnAfterRetirement,
        annualInflation: "0.05",
      });

      const after = await caller.retirement.retirementSettings.list();
      const firstAfter = after.find(
        (s) => s.personId === personA && s.profileId === firstProfileId,
      )!;
      const secondAfter = after.find(
        (s) => s.personId === personA && s.profileId === secondProfileId,
      )!;
      expect(firstAfter.annualInflation).toBe("0.05");
      // The OTHER profile's row for the same person must be untouched.
      expect(secondAfter.annualInflation).toBe(secondRow.annualInflation);
    });

    it("retirementSettings.upsert's endAge fan-out stays within one profile", async () => {
      // Edit personA's endAge in firstProfileId; personB's row in
      // secondProfileId must not move.
      const before = await caller.retirement.retirementSettings.list();
      const secondPersonBRow = before.find(
        (s) => s.personId === personB && s.profileId === secondProfileId,
      )!;

      await caller.retirement.retirementSettings.upsert({
        personId: personA,
        profileId: firstProfileId,
        retirementAge: 65,
        endAge: 80,
        returnAfterRetirement: "0.06",
        annualInflation: "0.05",
        salaryAnnualIncrease: "0.03",
      });

      const after = await caller.retirement.retirementSettings.list();
      const firstPersonBRow = after.find(
        (s) => s.personId === personB && s.profileId === firstProfileId,
      )!;
      const secondPersonBAfter = after.find(
        (s) => s.personId === personB && s.profileId === secondProfileId,
      )!;
      // Fanned out WITHIN firstProfileId...
      expect(firstPersonBRow.endAge).toBe(80);
      // ...but secondProfileId's row for the same person is untouched.
      expect(secondPersonBAfter.endAge).toBe(secondPersonBRow.endAge);
    });

    it("retirementProfilePeople.upsertPerson only touches the targeted profile's row", async () => {
      await caller.retirement.retirementProfilePeople.upsertPerson({
        profileId: firstProfileId,
        personId: personA,
        retirementAge: 68,
      });
      const rows = await caller.retirement.retirementProfilePeople.list();
      const firstRow = rows.find(
        (r) => r.personId === personA && r.profileId === firstProfileId,
      )!;
      const secondRow = rows.find(
        (r) => r.personId === personA && r.profileId === secondProfileId,
      )!;
      expect(firstRow.retirementAge).toBe(68);
      // The clone in the other profile must not have moved.
      expect(secondRow.retirementAge).toBe(65);
    });

    it("retirementProfilePeople.upsertHouseholdFields fans endAge to every person WITHIN one profile only", async () => {
      await caller.retirement.retirementProfilePeople.upsertHouseholdFields({
        profileId: firstProfileId,
        endAge: 92,
      });
      const rows = await caller.retirement.retirementProfilePeople.list();
      const firstProfileRows = rows.filter(
        (r) => r.profileId === firstProfileId,
      );
      const secondProfileRows = rows.filter(
        (r) => r.profileId === secondProfileId,
      );
      expect(firstProfileRows.every((r) => r.endAge === 92)).toBe(true);
      // secondProfileId's rows are untouched by the fan-out.
      expect(secondProfileRows.some((r) => r.endAge === 92)).toBe(false);
    });

    // `upsertPersonRaiseRate` targets one (profile, person)'s per-person row
    // and writes ONLY its raise rate.
    describe("upsertPersonRaiseRate (R53 — per-person Pre-Retirement Raise)", () => {
      it("sets a second household member's raise rate independently, touching nothing else", async () => {
        const before = await caller.retirement.retirementProfilePeople.list();
        const personARow = before.find(
          (s) => s.personId === personA && s.profileId === firstProfileId,
        )!;
        const personBOtherProfile = before.find(
          (s) => s.personId === personB && s.profileId === secondProfileId,
        )!;

        await caller.retirement.retirementSettings.upsertPersonRaiseRate({
          profileId: firstProfileId,
          personId: personB,
          salaryAnnualIncrease: "0.045",
        });

        const after = await caller.retirement.retirementProfilePeople.list();
        const personBAfter = after.find(
          (s) => s.personId === personB && s.profileId === firstProfileId,
        )!;
        const personAAfter = after.find(
          (s) => s.personId === personA && s.profileId === firstProfileId,
        )!;
        const personBOtherAfter = after.find(
          (s) => s.personId === personB && s.profileId === secondProfileId,
        )!;

        // Person B's rate in this profile is now the value we set — and it's
        // genuinely distinct from person A's (the whole point of the
        // per-person control).
        expect(personBAfter.salaryAnnualIncrease).toBe("0.045");
        expect(personAAfter.salaryAnnualIncrease).toBe(
          personARow.salaryAnnualIncrease,
        );
        expect(personAAfter.salaryAnnualIncrease).not.toBe("0.045");
        // The other profile's row for the same person is untouched.
        expect(personBOtherAfter.salaryAnnualIncrease).toBe(
          personBOtherProfile.salaryAnnualIncrease,
        );
        // No fan-out: only the one row moved, every other column on it too.
        expect(personBAfter.retirementAge).toBe(
          before.find(
            (s) => s.personId === personB && s.profileId === firstProfileId,
          )!.retirementAge,
        );
      });

      it("throws when no per-person row exists for that (profile, person)", async () => {
        await expect(
          caller.retirement.retirementSettings.upsertPersonRaiseRate({
            profileId: 999999,
            personId: personA,
            salaryAnnualIncrease: "0.03",
          }),
        ).rejects.toThrow();
      });
    });
  });

  it("update renames a profile", async () => {
    const updated = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      name: "Retire Early (renamed)",
    });
    expect(updated!.name).toBe("Retire Early (renamed)");
  });

  // taxParamsYear pins the profile's resolveTaxParams base year.
  // Reachable via this mutation (the column existed and was read
  // correctly, but nothing could ever set it).
  it("update sets and clears taxParamsYear", async () => {
    const pinned = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      taxParamsYear: 2025,
    });
    expect(pinned!.taxParamsYear).toBe(2025);

    const cleared = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      taxParamsYear: null,
    });
    expect(cleared!.taxParamsYear).toBeNull();
  });

  it("a copy keeps the profile's tax-law year", async () => {
    await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      taxParamsYear: 2025,
    });
    const copy = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: secondProfileId,
      name: "Tax-law year copy",
    });
    expect(copy!.taxParamsYear).toBe(2025);
    await caller.retirement.retirementProfiles.delete({ id: copy!.id });
    await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      taxParamsYear: null,
    });
  });

  it("a copy keeps its source's description unless it is given its own", async () => {
    const copy = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: secondProfileId,
      name: "Description copy",
    });
    expect(copy!.description).toBe("What if we both stop at 60?");
    const own = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: secondProfileId,
      name: "Own description",
      description: "Stop at 58",
    });
    expect(own!.description).toBe("Stop at 58");
    await caller.retirement.retirementProfiles.delete({ id: copy!.id });
    await caller.retirement.retirementProfiles.delete({ id: own!.id });
  });

  it("a copy keeps the profile's budget changes, and deleting it deletes its own", async () => {
    const change = await caller.retirement.retirementBudgetOverrides.create({
      profileId: secondProfileId,
      projectionYear: 2040,
      overrideMonthlyBudget: "4000",
      notes: "Downsize",
    });
    const copy = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: secondProfileId,
      name: "Budget changes copy",
    });
    const byProfile = async (id: number) =>
      (await caller.retirement.retirementBudgetOverrides.list())
        .filter((c) => c.profileId === id)
        .map((c) => [c.projectionYear, c.overrideMonthlyBudget, c.notes]);
    expect(await byProfile(copy!.id)).toEqual([[2040, "4000", "Downsize"]]);
    await caller.retirement.retirementProfiles.delete({ id: copy!.id });
    expect(await byProfile(copy!.id)).toEqual([]);
    expect(await byProfile(secondProfileId)).toHaveLength(1);
    await caller.retirement.retirementBudgetOverrides.delete({
      id: change!.id,
    });
  });

  it("update sets and clears the Retirement budget, and a copy keeps it", async () => {
    const budget = await caller.budget.createProfile({ name: "Retire on" });
    const set = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      retirementBudgetProfileId: budget!.id,
      retirementBudgetColumn: 1,
      retirementBudgetAmount: 90_000,
    });
    expect(set).toMatchObject({
      retirementBudgetProfileId: budget!.id,
      retirementBudgetColumn: 1,
      retirementBudgetAmount: "90000",
    });
    const copy = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: secondProfileId,
      name: "Retirement budget copy",
    });
    expect(copy).toMatchObject({
      retirementBudgetProfileId: budget!.id,
      retirementBudgetColumn: 1,
      retirementBudgetAmount: "90000",
    });
    await caller.retirement.retirementProfiles.delete({ id: copy!.id });
    const cleared = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      retirementBudgetProfileId: null,
      retirementBudgetColumn: null,
      retirementBudgetAmount: null,
    });
    expect(cleared).toMatchObject({
      retirementBudgetProfileId: null,
      retirementBudgetColumn: null,
      retirementBudgetAmount: null,
    });
  });

  it("update with another Budget Profile and no column clears the column", async () => {
    const first = await caller.budget.createProfile({ name: "Column first" });
    const other = await caller.budget.createProfile({ name: "Column other" });
    await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      retirementBudgetProfileId: first!.id,
      retirementBudgetColumn: 1,
    });
    const moved = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      retirementBudgetProfileId: other!.id,
    });
    expect(moved).toMatchObject({
      retirementBudgetProfileId: other!.id,
      retirementBudgetColumn: null,
    });
    const kept = await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      retirementBudgetColumn: 1,
    });
    expect(kept).toMatchObject({
      retirementBudgetProfileId: other!.id,
      retirementBudgetColumn: 1,
    });
    await caller.retirement.retirementProfiles.update({
      id: secondProfileId,
      retirementBudgetProfileId: null,
      retirementBudgetColumn: null,
    });
  });

  it("update refuses a Retirement budget on a Budget Profile that doesn't exist", async () => {
    await expect(
      caller.retirement.retirementProfiles.update({
        id: secondProfileId,
        retirementBudgetProfileId: 999_999,
      }),
    ).rejects.toThrow("That Budget Profile doesn't exist.");
  });

  it("update rejects an out-of-range taxParamsYear", async () => {
    await expect(
      caller.retirement.retirementProfiles.update({
        id: secondProfileId,
        taxParamsYear: 1900,
      }),
    ).rejects.toThrow();
  });

  it("delete refuses to remove the only remaining profile", async () => {
    // secondProfileId still exists alongside firstProfileId at this point,
    // so deleting ONE of two is fine -- but deleting the last one left must
    // fail. Delete secondProfileId first, then assert the guard on the last.
    await caller.retirement.retirementProfiles.delete({ id: secondProfileId });
    const rows = await caller.retirement.retirementProfiles.list();
    expect(rows).toHaveLength(1);

    await expect(
      caller.retirement.retirementProfiles.delete({ id: firstProfileId }),
    ).rejects.toThrow(/only remaining/);
  });

  it("delete refuses to remove the active profile", async () => {
    const recreated = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: firstProfileId,
      name: "Second profile again",
    });
    await caller.settings.appSettings.upsert({
      key: "active_retirement_profile_id",
      value: firstProfileId,
    });
    await expect(
      caller.retirement.retirementProfiles.delete({ id: firstProfileId }),
    ).rejects.toThrow(/active profile/);
    // Cleanup for the next test -- the non-active one deletes fine.
    await caller.retirement.retirementProfiles.delete({ id: recreated!.id });
  });

  it("delete refuses the implicitly active profile when the setting is unset or stale", async () => {
    const other = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: firstProfileId,
      name: "Higher id",
    });
    const lowestId = Math.min(firstProfileId, other!.id);
    const highestId = Math.max(firstProfileId, other!.id);

    // Unset: the lowest id is the active profile.
    db.delete(sqliteSchema.appSettings)
      .where(eq(sqliteSchema.appSettings.key, "active_retirement_profile_id"))
      .run();
    await expect(
      caller.retirement.retirementProfiles.delete({ id: lowestId }),
    ).rejects.toThrow(/active profile/);

    // Stale (points at a profile that no longer exists): same fallback.
    await caller.settings.appSettings.upsert({
      key: "active_retirement_profile_id",
      value: 999999,
    });
    await expect(
      caller.retirement.retirementProfiles.delete({ id: lowestId }),
    ).rejects.toThrow(/active profile/);

    // The non-active one still deletes.
    await caller.retirement.retirementProfiles.delete({ id: highestId });
  });

  it("delete refuses to remove a profile a Plan is set to", async () => {
    const recreated = await caller.retirement.retirementProfiles.duplicate({
      sourceProfileId: firstProfileId,
      name: "Pinned by a Plan",
    });
    const [plan] = db
      .insert(sqliteSchema.scenarios)
      .values({ name: "Test Plan", retirementProfileId: recreated!.id })
      .returning()
      .all();
    await expect(
      caller.retirement.retirementProfiles.delete({ id: recreated!.id }),
    ).rejects.toThrow(/used by Plan Test Plan/);
    // Remove the Plan so the profile can go.
    await caller.settings.scenarios.delete({ id: plan!.id });
    await caller.retirement.retirementProfiles.delete({ id: recreated!.id });
  });

  describe("auth", () => {
    it("viewer can list retirement profiles", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        const rows = await viewerCaller.retirement.retirementProfiles.list();
        expect(Array.isArray(rows)).toBe(true);
      } finally {
        vc();
      }
    });

    it("viewer cannot duplicate a retirement profile", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        await expect(
          viewerCaller.retirement.retirementProfiles.duplicate({
            sourceProfileId: firstProfileId,
            name: "Nope",
          }),
        ).rejects.toThrow();
      } finally {
        vc();
      }
    });
  });
});
