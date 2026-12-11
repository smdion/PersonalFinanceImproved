/* eslint-disable no-restricted-syntax -- as unknown as casts required for Drizzle ORM test type coercion */
/**
 * Savings router integration tests.
 *
 * Covers: plannedTransactions (create/update/delete), allocationOverrides
 * (upsert/delete/deleteMonth), linkGoalToApi, unlinkGoalFromApi,
 * convertBudgetItemToGoal, convertGoalToBudgetItem, linkReimbursementCategory,
 * transfers (create/delete), and computeSummary.
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestCallerFor,
  seedStandardDataset,
  seedSavingsGoal,
  seedSavingsGoalAllocation,
  seedBudgetItem,
  seedBudgetProfile,
} from "./setup";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as sqliteSchema from "@/lib/db/schema-sqlite";
import * as sqliteTables from "@/lib/db/schema-sqlite";
import {
  getActiveBudgetApi,
  getClientForService,
  cacheGet,
  BudgetApiError,
} from "@/lib/budget-api";
import { serviceError, userMessageFor } from "@/lib/budget-api/errors";
import type { BudgetMonthDetail } from "@/lib/budget-api/types";
import type { BudgetAPIClient } from "@/lib/budget-api";
import { goalClient } from "../helpers/goal-client";
import { budgetRouter } from "@/server/routers/budget";
import { savingsRouter } from "@/server/routers/savings";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  savings: savingsRouter,
});

vi.mock("@/lib/budget-api", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/budget-api")>(
      "@/lib/budget-api",
    );
  return {
    getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
    getBudgetAPIClient: vi.fn().mockResolvedValue(null),
    cacheGet: vi.fn().mockResolvedValue(null),
    getClientForService: vi.fn().mockResolvedValue(null),
    refreshCategoryCache: vi.fn().mockResolvedValue(undefined),
    // Real class — pushContributionsToApi does `err instanceof BudgetApiError`.
    BudgetApiError: actual.BudgetApiError,
    isTransientError: actual.isTransientError,
  };
});

// ══════════════════════════════════════════════════════════════════════════════
// plannedTransactions
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.plannedTransactions", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let goalId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    goalId = seedSavingsGoal(db, {
      name: "Vacation Fund",
      targetAmount: "5000",
    });
  });

  afterAll(() => cleanup());

  // ── CREATE ──

  describe("create", () => {
    it("creates a planned transaction for a goal", async () => {
      const result = await caller.savings.plannedTransactions.create({
        goalId,
        transactionDate: "2026-06-01",
        amount: "250",
        description: "Vacation deposit",
        isRecurring: false,
      });
      expect(result).toBeDefined();
      expect(result!.goalId).toBe(goalId);
      expect(result!.description).toBe("Vacation deposit");
      expect(result!.transactionDate).toBe("2026-06-01");
      expect(result!.isRecurring).toBe(false);
    });

    it("creates a recurring planned transaction with recurrenceMonths", async () => {
      const result = await caller.savings.plannedTransactions.create({
        goalId,
        transactionDate: "2026-07-01",
        amount: "100",
        description: "Monthly auto-deposit",
        isRecurring: true,
        recurrenceMonths: 12,
      });
      expect(result).toBeDefined();
      expect(result!.isRecurring).toBe(true);
      expect(result!.recurrenceMonths).toBe(12);
    });

    it("creates a withdrawal with a negative amount", async () => {
      const result = await caller.savings.plannedTransactions.create({
        goalId,
        transactionDate: "2026-08-15",
        amount: "-500",
        description: "Vacation spend",
        isRecurring: false,
      });
      expect(result).toBeDefined();
      expect(result!.amount).toBe("-500");
    });

    it("rejects an invalid date format", async () => {
      await expect(
        caller.savings.plannedTransactions.create({
          goalId,
          transactionDate: "06-01-2026",
          amount: "100",
          description: "Bad date",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });

    it("rejects a non-numeric amount", async () => {
      await expect(
        caller.savings.plannedTransactions.create({
          goalId,
          transactionDate: "2026-06-01",
          amount: "abc",
          description: "Bad amount",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });

    it("rejects an empty description", async () => {
      await expect(
        caller.savings.plannedTransactions.create({
          goalId,
          transactionDate: "2026-06-01",
          amount: "100",
          description: "",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });
  });

  // ── UPDATE ──

  describe("update", () => {
    let txId: number;

    beforeAll(async () => {
      const tx = await caller.savings.plannedTransactions.create({
        goalId,
        transactionDate: "2026-09-01",
        amount: "300",
        description: "Original description",
        isRecurring: false,
      });
      txId = tx!.id;
    });

    it("updates the description and amount", async () => {
      const result = await caller.savings.plannedTransactions.update({
        id: txId,
        goalId,
        transactionDate: "2026-09-01",
        amount: "350",
        description: "Updated description",
        isRecurring: false,
      });
      expect(result).toBeDefined();
      expect(result!.id).toBe(txId);
      expect(result!.amount).toBe("350");
      expect(result!.description).toBe("Updated description");
    });

    it("updates recurring flag and recurrenceMonths", async () => {
      const result = await caller.savings.plannedTransactions.update({
        id: txId,
        goalId,
        transactionDate: "2026-09-01",
        amount: "350",
        description: "Updated description",
        isRecurring: true,
        recurrenceMonths: 6,
      });
      expect(result!.isRecurring).toBe(true);
      expect(result!.recurrenceMonths).toBe(6);
    });

    it("updates the transaction date", async () => {
      const result = await caller.savings.plannedTransactions.update({
        id: txId,
        goalId,
        transactionDate: "2026-10-01",
        amount: "350",
        description: "Updated description",
        isRecurring: false,
      });
      expect(result!.transactionDate).toBe("2026-10-01");
    });

    it("rejects update with invalid date format", async () => {
      await expect(
        caller.savings.plannedTransactions.update({
          id: txId,
          goalId,
          transactionDate: "bad-date",
          amount: "100",
          description: "desc",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });
  });

  // ── DELETE ──

  describe("delete", () => {
    it("deletes a planned transaction by id", async () => {
      const tx = await caller.savings.plannedTransactions.create({
        goalId,
        transactionDate: "2026-11-01",
        amount: "100",
        description: "To be deleted",
        isRecurring: false,
      });
      await expect(
        caller.savings.plannedTransactions.delete({ id: tx!.id }),
      ).resolves.toBeDefined();
    });

    it("does not throw when deleting a non-existent id", async () => {
      await expect(
        caller.savings.plannedTransactions.delete({ id: 999999 }),
      ).resolves.toBeDefined();
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// allocationOverrides
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.allocationOverrides", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let goalId: number;
  let goalId2: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    goalId = seedSavingsGoal(db, {
      name: "House Fund",
      targetAmount: "50000",
    });
    goalId2 = seedSavingsGoal(db, {
      name: "Car Fund",
      targetAmount: "20000",
    });
  });

  afterAll(() => cleanup());

  // ── UPSERT ──

  describe("upsert", () => {
    it("inserts a new override for a goal and month", async () => {
      const result = await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-04-01",
        amount: 800,
      });
      expect(result).toBeDefined();
      expect(result!.goalId).toBe(goalId);
      expect(result!.monthDate).toBe("2026-04-01");
      expect(Number(result!.amount)).toBe(800);
    });

    it("updates an existing override for the same goal and month", async () => {
      await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-05-01",
        amount: 500,
      });
      const result = await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-05-01",
        amount: 750,
      });
      expect(result).toBeDefined();
      expect(Number(result!.amount)).toBe(750);
    });

    it("inserts separate overrides for different months of the same goal", async () => {
      const r1 = await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-06-01",
        amount: 600,
      });
      const r2 = await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-07-01",
        amount: 700,
      });
      expect(r1!.monthDate).toBe("2026-06-01");
      expect(r2!.monthDate).toBe("2026-07-01");
    });

    it("inserts overrides for different goals on the same month", async () => {
      const r1 = await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-08-01",
        amount: 400,
      });
      const r2 = await caller.savings.allocationOverrides.upsert({
        goalId: goalId2,
        monthDate: "2026-08-01",
        amount: 200,
      });
      expect(r1!.goalId).toBe(goalId);
      expect(r2!.goalId).toBe(goalId2);
    });

    it("rejects invalid monthDate format", async () => {
      await expect(
        caller.savings.allocationOverrides.upsert({
          goalId,
          monthDate: "2026-04",
          amount: 100,
        }),
      ).rejects.toThrow();
    });
  });

  // ── DELETE ──

  describe("delete", () => {
    it("deletes an existing override by goalId and monthDate", async () => {
      await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-09-01",
        amount: 300,
      });
      const result = await caller.savings.allocationOverrides.delete({
        goalId,
        monthDate: "2026-09-01",
      });
      expect(result).toEqual({ ok: true });
    });

    it("returns ok:true when no matching override exists", async () => {
      const result = await caller.savings.allocationOverrides.delete({
        goalId,
        monthDate: "2000-01-01",
      });
      expect(result).toEqual({ ok: true });
    });

    it("only deletes the target goal's override, not other goals on the same month", async () => {
      await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-10-01",
        amount: 500,
      });
      await caller.savings.allocationOverrides.upsert({
        goalId: goalId2,
        monthDate: "2026-10-01",
        amount: 200,
      });
      // Delete only goalId's override
      await caller.savings.allocationOverrides.delete({
        goalId,
        monthDate: "2026-10-01",
      });
      // goalId2's override for the same month should still exist — upsert will update not insert
      const r = await caller.savings.allocationOverrides.upsert({
        goalId: goalId2,
        monthDate: "2026-10-01",
        amount: 200,
      });
      expect(Number(r!.amount)).toBe(200);
    });
  });

  // ── DELETE MONTH ──

  describe("deleteMonth", () => {
    it("deletes all overrides across all goals for a given month", async () => {
      const month = "2026-11-01";
      await caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: month,
        amount: 400,
      });
      await caller.savings.allocationOverrides.upsert({
        goalId: goalId2,
        monthDate: month,
        amount: 200,
      });
      const result = await caller.savings.allocationOverrides.deleteMonth({
        monthDates: [month],
      });
      expect(result).toEqual({ ok: true });
    });

    it("deletes overrides across multiple months at once", async () => {
      const months = ["2027-01-01", "2027-02-01"];
      for (const m of months) {
        await caller.savings.allocationOverrides.upsert({
          goalId,
          monthDate: m,
          amount: 300,
        });
      }
      const result = await caller.savings.allocationOverrides.deleteMonth({
        monthDates: months,
      });
      expect(result).toEqual({ ok: true });
    });

    it("returns ok:true with an empty monthDates array", async () => {
      const result = await caller.savings.allocationOverrides.deleteMonth({
        monthDates: [],
      });
      expect(result).toEqual({ ok: true });
    });

    it("returns ok:true when months have no overrides", async () => {
      const result = await caller.savings.allocationOverrides.deleteMonth({
        monthDates: ["2099-01-01"],
      });
      expect(result).toEqual({ ok: true });
    });

    it("rejects monthDates entries with invalid format", async () => {
      await expect(
        caller.savings.allocationOverrides.deleteMonth({
          monthDates: ["2026-11"],
        }),
      ).rejects.toThrow();
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// linkGoalToApi / unlinkGoalFromApi
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.linkGoalToApi / unlinkGoalFromApi", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let rawDb: Awaited<ReturnType<typeof createTestCaller>>["rawDb"];
  let cleanup: () => void;
  let goalId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    rawDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    goalId = seedSavingsGoal(db, {
      name: "Sinking Fund",
      targetAmount: "3000",
    });
  });

  afterAll(() => cleanup());

  describe("linkGoalToApi", () => {
    it("links a goal to a budget API category", async () => {
      const result = await caller.savings.linkGoalToApi({
        goalId,
        service: "ynab",
        apiCategoryId: "cat-abc-123",
        apiCategoryName: "Sinking Fund Category",
      });
      expect(result).toEqual({ ok: true });
    });

    it("can re-link a goal to a different API category", async () => {
      const result = await caller.savings.linkGoalToApi({
        goalId,
        service: "ynab",
        apiCategoryId: "cat-xyz-999",
        apiCategoryName: "New Category Name",
      });
      expect(result).toEqual({ ok: true });
    });

    it("refuses a category another fund is already linked to", async () => {
      const other = seedSavingsGoal(db, { name: "Other Fund" });
      await expect(
        caller.savings.linkGoalToApi({
          goalId: other,
          service: "ynab",
          apiCategoryId: "cat-xyz-999",
          apiCategoryName: "New Category Name",
        }),
      ).rejects.toThrow(/Sinking Fund is already linked/);
    });

    it("rejects empty apiCategoryId", async () => {
      await expect(
        caller.savings.linkGoalToApi({
          goalId,
          service: "ynab",
          apiCategoryId: "",
          apiCategoryName: "Some Name",
        }),
      ).rejects.toThrow();
    });

    it("rejects empty apiCategoryName", async () => {
      await expect(
        caller.savings.linkGoalToApi({
          goalId,
          service: "ynab",
          apiCategoryId: "cat-abc",
          apiCategoryName: "",
        }),
      ).rejects.toThrow();
    });

    it("keeps a YNAB link and an Actual link on the SAME goal isolated — the core fix", async () => {
      const dualGoalId = seedSavingsGoal(db, {
        name: "Dual-Service Goal",
        targetAmount: "5000",
      });
      await caller.savings.linkGoalToApi({
        goalId: dualGoalId,
        service: "ynab",
        apiCategoryId: "ynab-only-cat",
        apiCategoryName: "YNAB Category",
      });
      await caller.savings.linkGoalToApi({
        goalId: dualGoalId,
        service: "actual",
        apiCategoryId: "actual-only-cat",
        apiCategoryName: "Actual Category",
      });

      const { loadSavingsGoalLinks } =
        await import("@/server/data/category-links");
      const ynabLinks = await loadSavingsGoalLinks(
        rawDb,
        [dualGoalId],
        "ynab",
        "primary",
      );
      const actualLinks = await loadSavingsGoalLinks(
        rawDb,
        [dualGoalId],
        "actual",
        "primary",
      );
      // Linking to Actual must NOT have clobbered the YNAB link.
      expect(ynabLinks.get(dualGoalId)?.categoryId).toBe("ynab-only-cat");
      expect(actualLinks.get(dualGoalId)?.categoryId).toBe("actual-only-cat");
    });
  });

  describe("unlinkGoalFromApi", () => {
    it("unlinks a previously linked goal from the budget API", async () => {
      await caller.savings.linkGoalToApi({
        goalId,
        service: "ynab",
        apiCategoryId: "cat-abc-123",
        apiCategoryName: "Sinking Fund Category",
      });
      const result = await caller.savings.unlinkGoalFromApi({
        goalId,
        service: "ynab",
      });
      expect(result).toEqual({ ok: true });
    });

    it("succeeds when unlinking a goal that was never linked", async () => {
      const freshGoalId = seedSavingsGoal(db, {
        name: "Never Linked Goal",
        targetAmount: "1000",
      });
      const result = await caller.savings.unlinkGoalFromApi({
        goalId: freshGoalId,
        service: "ynab",
      });
      expect(result).toEqual({ ok: true });
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// convertBudgetItemToGoal
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.convertBudgetItemToGoal", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let rawDb: Awaited<ReturnType<typeof createTestCaller>>["rawDb"];
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    rawDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    profileId = await seedBudgetProfile(db, "Conversion Budget", true);
  });

  afterAll(() => cleanup());

  it("converts a budget item linked to a service into a savings goal, copying the link", async () => {
    const itemId = seedBudgetItem(db, profileId, {
      category: "Savings",
      subcategory: "New Car",
      amounts: [300],
    });
    await caller.budget.linkToApi({
      budgetItemId: itemId,
      service: "ynab",
      apiCategoryId: "ynab-cat-car-001",
      apiCategoryName: "New Car Fund",
    });
    const result = await caller.savings.convertBudgetItemToGoal({
      budgetItemId: itemId,
      goalName: "New Car Savings Goal",
      monthlyContribution: "300",
      targetAmount: "15000",
      targetMode: "fixed",
      service: "ynab",
    });
    expect(result).toBeDefined();
    expect(result!.name).toBe("New Car Savings Goal");
    // The raw (dead) columns on the newly-created goal stay null — the
    // link lives in savings_goal_category_links instead.
    expect(result!.apiCategoryId).toBeNull();

    const { loadSavingsGoalLinks } =
      await import("@/server/data/category-links");
    const links = await loadSavingsGoalLinks(
      rawDb,
      [result!.id],
      "ynab",
      "primary",
    );
    expect(links.get(result!.id)).toMatchObject({
      categoryId: "ynab-cat-car-001",
      categoryName: "New Car Fund",
    });
  });

  it("creates a goal with no copied link when the budget item has none for the given service", async () => {
    const itemId = seedBudgetItem(db, profileId, {
      category: "Savings",
      subcategory: "Rainy Day",
      amounts: [100],
    });
    const result = await caller.savings.convertBudgetItemToGoal({
      budgetItemId: itemId,
      goalName: "Rainy Day Goal",
      monthlyContribution: "100",
      targetMode: "ongoing",
      service: "ynab",
    });
    expect(result!.name).toBe("Rainy Day Goal");
    expect(result!.apiCategoryId).toBeNull();

    const { loadSavingsGoalLinks } =
      await import("@/server/data/category-links");
    const links = await loadSavingsGoalLinks(
      rawDb,
      [result!.id],
      "ynab",
      "primary",
    );
    expect(links.has(result!.id)).toBe(false);
  });

  it("applies the given targetMode to the resulting goal", async () => {
    const itemId = seedBudgetItem(db, profileId, {
      category: "Savings",
      subcategory: "Ongoing Goal",
      amounts: [50],
    });
    const result = await caller.savings.convertBudgetItemToGoal({
      budgetItemId: itemId,
      goalName: "Ongoing Goal",
      monthlyContribution: "50",
      targetMode: "ongoing",
    });
    expect(result!.targetMode).toBe("ongoing");
  });

  it("converts a budget item to a bucket goal", async () => {
    const itemId = seedBudgetItem(db, profileId, {
      category: "Savings",
      subcategory: "Holding Bucket",
      amounts: [0],
    });
    const result = await caller.savings.convertBudgetItemToGoal({
      budgetItemId: itemId,
      goalName: "Holding Bucket",
      monthlyContribution: "0",
      targetMode: "bucket",
    });
    expect(result!.targetMode).toBe("bucket");
  });

  it("throws NOT_FOUND for a non-existent budget item", async () => {
    await expect(
      caller.savings.convertBudgetItemToGoal({
        budgetItemId: 999999,
        goalName: "Ghost Goal",
        monthlyContribution: "0",
        targetMode: "ongoing",
      }),
    ).rejects.toThrow("Budget item not found");
  });

  it("deletes the source budget item after conversion (idempotency check)", async () => {
    const itemId = seedBudgetItem(db, profileId, {
      category: "Savings",
      subcategory: "Vacation",
      amounts: [200],
    });
    await caller.savings.convertBudgetItemToGoal({
      budgetItemId: itemId,
      goalName: "Vacation Goal",
      monthlyContribution: "200",
      targetMode: "ongoing",
    });
    // The budget item is gone — a second attempt must throw NOT_FOUND
    await expect(
      caller.savings.convertBudgetItemToGoal({
        budgetItemId: itemId,
        goalName: "Duplicate Goal",
        monthlyContribution: "0",
        targetMode: "ongoing",
      }),
    ).rejects.toThrow("Budget item not found");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// convertGoalToBudgetItem
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.convertGoalToBudgetItem", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let rawDb: Awaited<ReturnType<typeof createTestCaller>>["rawDb"];
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    rawDb = ctx.rawDb;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  it("the budget item keeps the goal's monthly funding", async () => {
    const own = await createTestCaller();
    try {
      const profileId = await seedBudgetProfile(own.db, "Funded Budget", true);
      const goalId = seedSavingsGoal(own.db, { name: "Funded Goal" });
      seedSavingsGoalAllocation(own.db, goalId, profileId, {
        monthlyContribution: "125",
      });
      const item = await own.caller.savings.convertGoalToBudgetItem({
        goalId,
        category: "Savings",
        subcategory: "Funded Goal",
      });
      expect(new Set(item!.amounts)).toEqual(new Set([125]));
    } finally {
      own.cleanup();
    }
  });

  it("converts a savings goal to a budget item using the active budget profile, copying the link", async () => {
    const profileId = await seedBudgetProfile(db, "Active Budget", true);
    const goalId = seedSavingsGoal(db, {
      name: "Convertible Goal",
      targetAmount: "8000",
    });
    await caller.savings.linkGoalToApi({
      goalId,
      service: "ynab",
      apiCategoryId: "ynab-savings-001",
      apiCategoryName: "Savings Bucket",
    });
    const result = await caller.savings.convertGoalToBudgetItem({
      goalId,
      category: "Savings",
      subcategory: "Convertible Goal",
      isEssential: false,
      service: "ynab",
    });
    expect(result).toBeDefined();
    expect(result!.category).toBe("Savings");
    expect(result!.subcategory).toBe("Convertible Goal");
    expect(result!.profileId).toBe(profileId);
    // Raw (dead) columns stay null on the new item — the link lives in
    // budget_item_category_links instead.
    expect(result!.apiCategoryId).toBeNull();

    const { loadBudgetItemLinks } =
      await import("@/server/data/category-links");
    const links = await loadBudgetItemLinks(rawDb, [result!.id], "ynab");
    expect(links.get(result!.id)).toMatchObject({
      categoryId: "ynab-savings-001",
      categoryName: "Savings Bucket",
    });
  });

  it("transfers the isEssential flag to the new budget item", async () => {
    await seedBudgetProfile(db, "Essential Budget", true);
    const goalId = seedSavingsGoal(db, {
      name: "Essential Goal",
      targetAmount: "2000",
    });
    const result = await caller.savings.convertGoalToBudgetItem({
      goalId,
      category: "Essentials",
      subcategory: "Insurance",
      isEssential: true,
    });
    expect(result!.isEssential).toBe(true);
  });

  it("throws NOT_FOUND for a non-existent goal", async () => {
    await seedBudgetProfile(db, "Fallback Budget", true);
    await expect(
      caller.savings.convertGoalToBudgetItem({
        goalId: 999999,
        category: "Savings",
        subcategory: "Ghost",
        isEssential: false,
      }),
    ).rejects.toThrow("Savings goal not found");
  });

  it("refuses with no active budget profile, as every budget edit does", async () => {
    const freshCtx = await createTestCaller();
    try {
      const freshGoalId = seedSavingsGoal(freshCtx.db, {
        name: "Homeless Goal",
        targetAmount: "1000",
      });
      await expect(
        freshCtx.caller.savings.convertGoalToBudgetItem({
          goalId: freshGoalId,
          category: "Savings",
          subcategory: "Something",
          isEssential: false,
        }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "No active profile",
      });
    } finally {
      freshCtx.cleanup();
    }
  });

  it("refuses a recalculation with no budget profile, or one that was deleted", async () => {
    const freshCtx = await createTestCaller();
    try {
      const refused = { code: "BAD_REQUEST", message: "No active profile" };
      await expect(
        freshCtx.caller.savings.recalculateAllocation(),
      ).rejects.toMatchObject(refused);
      await expect(
        freshCtx.caller.savings.lockInAllocationPercent({ profileId: 999_999 }),
      ).rejects.toMatchObject(refused);
    } finally {
      freshCtx.cleanup();
    }
  });

  it("deletes the savings goal after conversion (idempotency check)", async () => {
    await seedBudgetProfile(db, "Delete Check Budget", true);
    const goalId = seedSavingsGoal(db, {
      name: "One-Time Goal",
      targetAmount: "500",
    });
    await caller.savings.convertGoalToBudgetItem({
      goalId,
      category: "Misc",
      subcategory: "One-Time",
      isEssential: false,
    });
    await expect(
      caller.savings.convertGoalToBudgetItem({
        goalId,
        category: "Misc",
        subcategory: "One-Time",
        isEssential: false,
      }),
    ).rejects.toThrow("Savings goal not found");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// linkReimbursementCategory
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.linkReimbursementCategory", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let rawDb: Awaited<ReturnType<typeof createTestCaller>>["rawDb"];
  let cleanup: () => void;
  let efundGoalId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    rawDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    efundGoalId = seedSavingsGoal(db, {
      name: "Emergency Fund",
      targetAmount: "15000",
      isEmergencyFund: true,
    });
  });

  afterAll(() => cleanup());

  it("links a reimbursement category to the e-fund goal", async () => {
    const result = await caller.savings.linkReimbursementCategory({
      goalId: efundGoalId,
      service: "ynab",
      apiCategoryId: "reimb-cat-001",
    });
    expect(result).toEqual({ ok: true });
  });

  it("can update the reimbursement category to a different id", async () => {
    const result = await caller.savings.linkReimbursementCategory({
      goalId: efundGoalId,
      service: "ynab",
      apiCategoryId: "reimb-cat-002",
    });
    expect(result).toEqual({ ok: true });
  });

  it("clears the reimbursement category when apiCategoryId is null", async () => {
    const result = await caller.savings.linkReimbursementCategory({
      goalId: efundGoalId,
      service: "ynab",
      apiCategoryId: null,
    });
    expect(result).toEqual({ ok: true });
  });

  it("works on a non-emergency-fund goal (no restriction in the router)", async () => {
    const regularGoalId = seedSavingsGoal(db, {
      name: "Regular Goal",
      targetAmount: "5000",
      isEmergencyFund: false,
    });
    const result = await caller.savings.linkReimbursementCategory({
      goalId: regularGoalId,
      service: "ynab",
      apiCategoryId: "reimb-cat-regular",
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects an empty string apiCategoryId (min(1) constraint)", async () => {
    await expect(
      caller.savings.linkReimbursementCategory({
        goalId: efundGoalId,
        service: "ynab",
        apiCategoryId: "",
      }),
    ).rejects.toThrow();
  });

  it("keeps YNAB and Actual reimbursement links on the SAME goal isolated", async () => {
    await caller.savings.linkReimbursementCategory({
      goalId: efundGoalId,
      service: "ynab",
      apiCategoryId: "reimb-ynab",
    });
    await caller.savings.linkReimbursementCategory({
      goalId: efundGoalId,
      service: "actual",
      apiCategoryId: "reimb-actual",
    });
    const { loadSavingsGoalLinks } =
      await import("@/server/data/category-links");
    const ynabLinks = await loadSavingsGoalLinks(
      rawDb,
      [efundGoalId],
      "ynab",
      "reimbursement",
    );
    const actualLinks = await loadSavingsGoalLinks(
      rawDb,
      [efundGoalId],
      "actual",
      "reimbursement",
    );
    expect(ynabLinks.get(efundGoalId)?.categoryId).toBe("reimb-ynab");
    expect(actualLinks.get(efundGoalId)?.categoryId).toBe("reimb-actual");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// transfers
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.transfers", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let fromGoalId: number;
  let toGoalId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    fromGoalId = seedSavingsGoal(db, {
      name: "Source Goal",
      targetAmount: "20000",
    });
    toGoalId = seedSavingsGoal(db, {
      name: "Destination Goal",
      targetAmount: "10000",
    });
  });

  afterAll(() => cleanup());

  // ── CREATE ──

  describe("create", () => {
    it("creates a transfer pair with withdrawal and deposit legs", async () => {
      const result = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-05-15",
        amount: 500,
        description: "Transfer to destination",
        isRecurring: false,
      });
      expect(result).toBeDefined();
      expect(result.pairId).toMatch(/^xfer_/);
      expect(result.withdrawal).toBeDefined();
      expect(result.deposit).toBeDefined();
      expect(result.withdrawal!.goalId).toBe(fromGoalId);
      expect(result.deposit!.goalId).toBe(toGoalId);
    });

    it("withdrawal is negative and deposit is positive for the same amount", async () => {
      const result = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-06-01",
        amount: 1000,
        description: "Large transfer",
        isRecurring: false,
      });
      expect(Number(result.withdrawal!.amount)).toBe(-1000);
      expect(Number(result.deposit!.amount)).toBe(1000);
    });

    it("both legs share the same transferPairId", async () => {
      const result = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-07-01",
        amount: 250,
        description: "Pair check",
        isRecurring: false,
      });
      expect(result.withdrawal!.transferPairId).toBe(result.pairId);
      expect(result.deposit!.transferPairId).toBe(result.pairId);
    });

    it("creates a recurring transfer with recurrenceMonths on both legs", async () => {
      const result = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-08-01",
        amount: 200,
        description: "Recurring transfer",
        isRecurring: true,
        recurrenceMonths: 3,
      });
      expect(result.withdrawal!.isRecurring).toBe(true);
      expect(result.deposit!.isRecurring).toBe(true);
      expect(result.withdrawal!.recurrenceMonths).toBe(3);
      expect(result.deposit!.recurrenceMonths).toBe(3);
    });

    it("refuses a transfer to the same fund, or to one that doesn't exist", async () => {
      const base = {
        transactionDate: "2026-09-01",
        amount: 100,
        description: "x",
        isRecurring: false,
      };
      await expect(
        caller.savings.transfers.create({
          ...base,
          fromGoalId,
          toGoalId: fromGoalId,
        }),
      ).rejects.toThrow(/fund it comes from/);
      await expect(
        caller.savings.transfers.create({
          ...base,
          fromGoalId,
          toGoalId: 999_999,
        }),
      ).rejects.toThrow(/no longer exists/);
    });

    it("editing one leg moves the other; deleting one leg deletes both", async () => {
      const { pairId, withdrawal } = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-10-01",
        amount: 300,
        description: "Pair edit",
        isRecurring: false,
      });
      await caller.savings.plannedTransactions.update({
        id: withdrawal!.id,
        goalId: fromGoalId,
        transactionDate: "2026-10-15",
        amount: "-450",
        description: "Pair edited",
        isRecurring: false,
      });
      const legs = () =>
        db
          .select()
          .from(sqliteTables.savingsPlannedTransactions)
          .all()
          .filter((t) => t.transferPairId === pairId);
      const deposit = legs().find((t) => t.goalId === toGoalId)!;
      expect(deposit.transactionDate).toBe("2026-10-15");
      expect(deposit.description).toBe("Pair edited");
      expect(Number(deposit.amount)).toBe(450);
      await caller.savings.plannedTransactions.delete({ id: deposit.id });
      expect(legs()).toHaveLength(0);
    });

    it("an edit of one leg that leaves out its recurrence keeps it on both legs", async () => {
      const { pairId, withdrawal } = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-11-01",
        amount: 200,
        description: "Monthly move",
        isRecurring: true,
        recurrenceMonths: 1,
      });
      await caller.savings.plannedTransactions.update({
        id: withdrawal!.id,
        goalId: fromGoalId,
        transactionDate: "2026-11-05",
        amount: "-200",
        description: "Monthly move, renamed",
      });
      const legs = db
        .select()
        .from(sqliteTables.savingsPlannedTransactions)
        .all()
        .filter((t) => t.transferPairId === pairId);
      expect(legs).toHaveLength(2);
      for (const leg of legs)
        expect(leg).toMatchObject({ isRecurring: true, recurrenceMonths: 1 });
    });

    it("rejects a zero amount (must be positive)", async () => {
      await expect(
        caller.savings.transfers.create({
          fromGoalId,
          toGoalId,
          transactionDate: "2026-09-01",
          amount: 0,
          description: "Zero transfer",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });

    it("rejects a negative amount (must be positive)", async () => {
      await expect(
        caller.savings.transfers.create({
          fromGoalId,
          toGoalId,
          transactionDate: "2026-09-01",
          amount: -100,
          description: "Negative transfer",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });

    it("rejects an invalid transactionDate format", async () => {
      await expect(
        caller.savings.transfers.create({
          fromGoalId,
          toGoalId,
          transactionDate: "May 1, 2026",
          amount: 100,
          description: "Bad date",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });

    it("rejects an empty description", async () => {
      await expect(
        caller.savings.transfers.create({
          fromGoalId,
          toGoalId,
          transactionDate: "2026-09-01",
          amount: 100,
          description: "",
          isRecurring: false,
        }),
      ).rejects.toThrow();
    });
  });

  // ── DELETE ──

  describe("delete", () => {
    it("deletes both legs of a transfer pair by pairId", async () => {
      const { pairId } = await caller.savings.transfers.create({
        fromGoalId,
        toGoalId,
        transactionDate: "2026-10-01",
        amount: 300,
        description: "To be deleted pair",
        isRecurring: false,
      });
      const result = await caller.savings.transfers.delete({
        transferPairId: pairId,
      });
      expect(result).toEqual({ ok: true });
    });

    it("returns ok:true when the pairId does not exist", async () => {
      const result = await caller.savings.transfers.delete({
        transferPairId: "xfer_nonexistent_abc",
      });
      expect(result).toEqual({ ok: true });
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// computeSummary
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.computeSummary", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    // Seed a standard dataset: budget profile + budget items + savings goal
    seedStandardDataset(db);
  });

  afterAll(() => cleanup());

  it("returns without error with minimal seeded data", async () => {
    await expect(caller.savings.computeSummary()).resolves.toBeDefined();
  });

  it("returns all expected top-level keys", async () => {
    const result = await caller.savings.computeSummary();
    expect(result).toHaveProperty("savings");
    expect(result).toHaveProperty("efund");
    expect(result).toHaveProperty("goals");
    expect(result).toHaveProperty("budgetTierLabels");
    expect(result).toHaveProperty("efundTierIndex");
    expect(result).toHaveProperty("plannedTransactions");
    expect(result).toHaveProperty("allocationOverrides");
  });

  it("goals is a non-empty array after seeding", async () => {
    const result = await caller.savings.computeSummary();
    expect(Array.isArray(result.goals)).toBe(true);
    expect(result.goals.length).toBeGreaterThan(0);
  });

  it("plannedTransactions is an array", async () => {
    const result = await caller.savings.computeSummary();
    expect(Array.isArray(result.plannedTransactions)).toBe(true);
  });

  it("allocationOverrides is an array", async () => {
    const result = await caller.savings.computeSummary();
    expect(Array.isArray(result.allocationOverrides)).toBe(true);
  });

  it("efund is null when no goal with isEmergencyFund=true exists", async () => {
    // seedStandardDataset seeds a goal with isEmergencyFund defaulting to false
    const result = await caller.savings.computeSummary();
    expect(result.efund).toBeNull();
  });

  it("efundTierIndex defaults to 0 when no app setting is present", async () => {
    const result = await caller.savings.computeSummary();
    expect(result.efundTierIndex).toBe(0);
  });

  it("budgetTierLabels reflects the active profile column labels", async () => {
    const result = await caller.savings.computeSummary();
    // seedStandardDataset uses columnLabels: ["Standard"]
    expect(Array.isArray(result.budgetTierLabels)).toBe(true);
    expect(result.budgetTierLabels).toContain("Standard");
  });

  it("accepts optional budgetTierOverride and echoes it as efundTierIndex", async () => {
    const result = await caller.savings.computeSummary({
      budgetTierOverride: 0,
    });
    expect(result.efundTierIndex).toBe(0);
  });

  it("planned transaction amounts are numeric (not strings) in summary output", async () => {
    const goalId = seedSavingsGoal(db, {
      name: "Amount Type Check Goal",
      targetAmount: "2000",
    });
    await caller.savings.plannedTransactions.create({
      goalId,
      transactionDate: "2026-06-01",
      amount: "123.45",
      description: "Type check tx",
      isRecurring: false,
    });
    const result = await caller.savings.computeSummary();
    for (const t of result.plannedTransactions) {
      expect(typeof t.amount).toBe("number");
    }
  });

  it("allocation override amounts are numeric in summary output", async () => {
    const goalId = seedSavingsGoal(db, {
      name: "Override Amount Type Goal",
      targetAmount: "1000",
    });
    await caller.savings.allocationOverrides.upsert({
      goalId,
      monthDate: "2026-07-01",
      amount: 75.5,
    });
    const result = await caller.savings.computeSummary();
    for (const o of result.allocationOverrides) {
      expect(typeof o.amount).toBe("number");
    }
  });

  it("returns efund populated when an emergency fund goal is present", async () => {
    const freshCtx = await createTestCaller();
    try {
      await seedBudgetProfile(freshCtx.db, "EFund Budget", true);
      seedSavingsGoal(freshCtx.db, {
        name: "Emergency Fund",
        targetAmount: "12000",
        isEmergencyFund: true,
        targetMonths: 3,
      });
      const result = await freshCtx.caller.savings.computeSummary();
      expect(result.efund).not.toBeNull();
      expect(result.efund).toHaveProperty("targetAmount");
      expect(result.efund).toHaveProperty("rawBalance");
    } finally {
      freshCtx.cleanup();
    }
  });

  it("newly created planned transactions appear in the next computeSummary call", async () => {
    const freshCtx = await createTestCaller();
    try {
      const goalId = seedSavingsGoal(freshCtx.db, {
        name: "Goal With TX",
        targetAmount: "5000",
      });
      await freshCtx.caller.savings.plannedTransactions.create({
        goalId,
        transactionDate: "2026-06-01",
        amount: "100",
        description: "Summary check tx",
        isRecurring: false,
      });
      const result = await freshCtx.caller.savings.computeSummary();
      expect(result.plannedTransactions.length).toBe(1);
      expect(result.plannedTransactions[0]!.goalId).toBe(goalId);
      expect(result.plannedTransactions[0]!.description).toBe(
        "Summary check tx",
      );
    } finally {
      freshCtx.cleanup();
    }
  });

  it("upserted allocation overrides appear in the next computeSummary call", async () => {
    const freshCtx = await createTestCaller();
    try {
      const goalId = seedSavingsGoal(freshCtx.db, {
        name: "Goal With Override",
        targetAmount: "3000",
      });
      await freshCtx.caller.savings.allocationOverrides.upsert({
        goalId,
        monthDate: "2026-05-01",
        amount: 175,
      });
      const result = await freshCtx.caller.savings.computeSummary();
      expect(result.allocationOverrides.length).toBe(1);
      expect(result.allocationOverrides[0]!.goalId).toBe(goalId);
      expect(result.allocationOverrides[0]!.amount).toBe(175);
    } finally {
      freshCtx.cleanup();
    }
  });
});

describe("savings.computeSummary: self-loans", () => {
  it("keeps a partly repaid self-loan outstanding ($1,000 with $500 repaid)", async () => {
    const ctx = await createTestCaller();
    try {
      seedStandardDataset(ctx.db);
      const efund = seedSavingsGoal(ctx.db, {
        name: "Invented reserve",
        targetAmount: "15000",
        isEmergencyFund: true,
      });
      // Stored at scale, as the writers store it: "500.00" < "1000.00" is
      // false as text and true as numbers.
      ctx.db
        .insert(sqliteTables.selfLoans)
        .values({
          fromGoalId: efund,
          amount: "1000.00",
          repaidAmount: "500.00",
          loanDate: "2026-01-15",
        })
        .run();
      const result = await ctx.caller.savings.computeSummary();
      expect(result.efund?.outstandingSelfLoans).toBe(500);
    } finally {
      ctx.cleanup();
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// savings.computeSummary — currentMonthBudgeted (the double-count fix,
// 2026-09-01). Both `balance` and `budgeted` must come from the SAME
// month-scoped cache entry (`months/${currentMonthKey}`) — see that
// block's own comment in savings.ts for why mixing a month-scoped
// `budgeted` read with the old generic "categories" balance read risked
// subtracting the wrong month's numbers.
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.computeSummary — currentMonthBudgeted", () => {
  function monthDetailFixture(
    categoryId: string,
    balance: number,
    budgeted: number,
  ): BudgetMonthDetail {
    return {
      month: "2026-09-01",
      income: 0,
      budgeted: 0,
      activity: 0,
      toBeBudgeted: 0,
      categories: [
        {
          id: categoryId,
          name: "Linked Category",
          groupId: "g1",
          groupName: "Group",
          hidden: false,
          budgeted,
          activity: 0,
          balance,
        },
      ],
    };
  }

  it("returns the month-scoped budgeted amount for an API-linked goal when the cache entry exists", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Linked Goal",
        isApiSyncEnabled: true,
        apiCategoryId: "cat-linked",
        isEmergencyFund: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "actual",
        apiCategoryId: "cat-linked",
        apiCategoryName: "Linked Goal",
      });

      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("actual");
      vi.mocked(cacheGet).mockImplementation((_db, _service, key: string) => {
        if (key.startsWith("months/")) {
          return Promise.resolve({
            data: monthDetailFixture("cat-linked", 500, 100),
            serverKnowledge: null,
            fetchedAt: new Date(),
          });
        }
        return Promise.resolve(null);
      });

      const result = await ctx.caller.savings.computeSummary();
      const goal = result.goals.find((g) => g.id === goalId);
      expect(goal).toBeDefined();
      expect(goal!.currentMonthBudgeted).toBe(100);
      // Balance also comes from the same month-scoped entry.
      const calcGoal = result.savings.goals.find((g) => g.goalId === goalId);
      expect(calcGoal!.current).toBe(500);
    } finally {
      ctx.cleanup();
    }
  });

  it("degrades to null (not a stale fallback) when the month-scoped cache entry is missing", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Linked Goal No Cache",
        isApiSyncEnabled: true,
        apiCategoryId: "cat-no-cache",
        isEmergencyFund: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "actual",
        apiCategoryId: "cat-no-cache",
        apiCategoryName: "Linked Goal No Cache",
      });

      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("actual");
      // Default mock (mockResolvedValue(null) from the factory) applies —
      // no months/ cache entry exists yet this month.
      const result = await ctx.caller.savings.computeSummary();
      const goal = result.goals.find((g) => g.id === goalId);
      expect(goal).toBeDefined();
      expect(goal!.currentMonthBudgeted).toBeNull();
    } finally {
      ctx.cleanup();
    }
  });

  it("is null for a goal that isn't API-linked, regardless of cache state", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Unlinked Goal",
        isApiSyncEnabled: false,
        apiCategoryId: null,
        isEmergencyFund: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });

      const result = await ctx.caller.savings.computeSummary();
      const goal = result.goals.find((g) => g.id === goalId);
      expect(goal).toBeDefined();
      expect(goal!.currentMonthBudgeted).toBeNull();
    } finally {
      ctx.cleanup();
    }
  });

  it("leaves currentMonthBudgeted null for a linked goal whose category isn't in the cached month (e.g. deleted/renamed remote category)", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Orphaned Link Goal",
        isApiSyncEnabled: true,
        apiCategoryId: "cat-gone",
        isEmergencyFund: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "actual",
        apiCategoryId: "cat-gone",
        apiCategoryName: "Orphaned Link Goal",
      });

      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("actual");
      vi.mocked(cacheGet).mockImplementation((_db, _service, key: string) => {
        if (key.startsWith("months/")) {
          // The cached month exists, but "cat-gone" isn't in it.
          return Promise.resolve({
            data: monthDetailFixture("cat-some-other-category", 500, 100),
            serverKnowledge: null,
            fetchedAt: new Date(),
          });
        }
        return Promise.resolve(null);
      });

      const result = await ctx.caller.savings.computeSummary();
      const goal = result.goals.find((g) => g.id === goalId);
      expect(goal).toBeDefined();
      expect(goal!.currentMonthBudgeted).toBeNull();
    } finally {
      ctx.cleanup();
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// savings.pushContributionsToApi — the active provider having no API for
// this write at all (currently only Actual) must be counted and reported
// separately from a real success, not silently treated as "nothing to
// push". See BudgetAPIClient.prepareGoalWrite.
// ══════════════════════════════════════════════════════════════════════════════

describe("savings.pushContributionsToApi", () => {
  it("a fund at $0 clears the target it had; one that never had one is left alone", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      for (const [name, cat] of [
        ["Had Target", "cat-had"],
        ["Never Had", "cat-never"],
      ] as const) {
        const goalId = seedSavingsGoal(ctx.db, { name });
        seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
          monthlyContribution: "0",
        });
        await ctx.caller.savings.linkGoalToApi({
          goalId,
          service: "ynab",
          apiCategoryId: cat,
          apiCategoryName: name,
        });
      }
      const write = vi.fn().mockResolvedValue(undefined);
      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("ynab");
      vi.mocked(getClientForService).mockResolvedValueOnce(
        goalClient(write) as unknown as BudgetAPIClient,
      );
      vi.mocked(cacheGet).mockResolvedValueOnce({
        data: [
          {
            categories: [
              { id: "cat-had", goalTarget: 300 },
              { id: "cat-never" },
            ],
          },
        ],
      } as never);
      const result = await ctx.caller.savings.pushContributionsToApi();
      expect(result.pushed).toBe(1);
      expect(write).toHaveBeenCalledExactlyOnceWith("cat-had", 0);
    } finally {
      ctx.cleanup();
    }
  });

  // Its current target is unknown, never read as none: the write is tried, and the
  // budget app's live read decides.
  it.each(["ynab", "actual"] as const)(
    "%s: a fund taken to zero whose category the cached list lacks is still written",
    async (service) => {
      const ctx = await createTestCaller();
      try {
        const { profileId } = seedStandardDataset(ctx.db);
        const goalId = seedSavingsGoal(ctx.db, { name: "Unlisted" });
        seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
          monthlyContribution: "0",
        });
        await ctx.caller.savings.linkGoalToApi({
          goalId,
          service,
          apiCategoryId: "cat-unlisted",
          apiCategoryName: "Unlisted",
        });
        const write = vi.fn().mockResolvedValue(undefined);
        vi.mocked(getActiveBudgetApi).mockResolvedValueOnce(service);
        vi.mocked(getClientForService).mockResolvedValueOnce(
          goalClient(write) as unknown as BudgetAPIClient,
        );
        vi.mocked(cacheGet).mockResolvedValueOnce({
          data: [{ categories: [{ id: "cat-other", goalTarget: 50 }] }],
        } as never);
        const result = await ctx.caller.savings.pushContributionsToApi();
        expect(result.pushed).toBe(1);
        expect(write).toHaveBeenCalledExactlyOnceWith("cat-unlisted", 0);
      } finally {
        ctx.cleanup();
      }
    },
  );

  it.each(["ynab", "actual"] as const)(
    "%s: the emergency fund's target is the Savings page's; with $0 essentials nothing is written",
    async (service) => {
      for (const essentials of [2_000, 0]) {
        const ctx = await createTestCaller();
        try {
          const budgetId = await seedBudgetProfile(ctx.db, "Budget", true);
          seedBudgetItem(ctx.db, budgetId, {
            isEssential: true,
            amounts: [essentials],
          });
          const goalId = seedSavingsGoal(ctx.db, {
            name: "Emergency Fund",
            isEmergencyFund: true,
            targetMonths: 3,
          });
          await ctx.caller.savings.linkGoalToApi({
            goalId,
            service,
            apiCategoryId: "cat-efund",
            apiCategoryName: "Emergency Fund",
          });
          const shown = (await ctx.caller.savings.computeSummary()).efund;
          const write = vi.fn().mockResolvedValue(undefined);
          vi.mocked(getActiveBudgetApi).mockResolvedValueOnce(service);
          vi.mocked(getClientForService).mockResolvedValueOnce(
            goalClient(write) as unknown as BudgetAPIClient,
          );
          await ctx.caller.savings.pushContributionsToApi();
          if (essentials > 0) {
            expect(shown?.targetAmount).toBe(6_000);
            expect(write).toHaveBeenCalledExactlyOnceWith("cat-efund", 6_000);
          } else {
            expect(shown?.neededAfterRepay).toBeNull();
            expect(write).not.toHaveBeenCalled();
          }
        } finally {
          ctx.cleanup();
        }
      }
    },
  );

  it("leaves a deactivated fund's category alone", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Retired Fund",
        isActive: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "ynab",
        apiCategoryId: "cat-retired",
        apiCategoryName: "Retired Fund",
      });
      const write = vi.fn().mockResolvedValue(undefined);
      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("ynab");
      vi.mocked(getClientForService).mockResolvedValueOnce(
        goalClient(write) as unknown as BudgetAPIClient,
      );
      const result = await ctx.caller.savings.pushContributionsToApi();
      expect(result.pushed).toBe(0);
      expect(write).not.toHaveBeenCalled();
    } finally {
      ctx.cleanup();
    }
  });

  it("counts a BudgetApiError('unsupported') as skippedUnsupported, not pushed — and never throws", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Synced Goal",
        isApiSyncEnabled: true,
        apiCategoryId: "cat-unsupported",
        isEmergencyFund: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "actual",
        apiCategoryId: "cat-unsupported",
        apiCategoryName: "Synced Goal",
      });

      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("actual");
      vi.mocked(getClientForService).mockResolvedValueOnce(
        goalClient(
          undefined,
          new BudgetApiError(
            "Actual Budget has no API to set a category's goal amount",
            "unsupported",
            null,
          ),
        ) as unknown as BudgetAPIClient,
      );

      const result = await ctx.caller.savings.pushContributionsToApi();
      expect(result).toEqual({
        pushed: 0,
        skippedUnsupported: 1,
        failed: 0,
        failureMessage: undefined,
        service: "actual",
      });
    } finally {
      ctx.cleanup();
    }
  });

  it("reads every target before writing any: a read that fails stops the push with nothing written", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      for (const [name, cat] of [
        ["First", "cat-first"],
        ["Second", "cat-second"],
      ] as const) {
        const goalId = seedSavingsGoal(ctx.db, { name });
        seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
          monthlyContribution: "100",
        });
        await ctx.caller.savings.linkGoalToApi({
          goalId,
          service: "ynab",
          apiCategoryId: cat,
          apiCategoryName: name,
        });
      }
      const write = vi.fn().mockResolvedValue(undefined);
      const client = goalClient(write);
      client.prepareGoalWrite
        .mockImplementationOnce(async (id, _shape, amount) => ({
          apply: () => write(id, amount),
        }))
        .mockRejectedValueOnce(
          new BudgetApiError("401 Unauthorized", "auth", 401),
        );
      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("ynab");
      vi.mocked(getClientForService).mockResolvedValueOnce(
        client as unknown as BudgetAPIClient,
      );

      await expect(ctx.caller.savings.pushContributionsToApi()).rejects.toThrow(
        "401 Unauthorized",
      );
      expect(client.prepareGoalWrite).toHaveBeenCalledTimes(2);
      expect(write).not.toHaveBeenCalled();
    } finally {
      ctx.cleanup();
    }
  });

  it("a goal linked to a category Actual no longer has stops the push before any write, naming the goal", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, { name: "Roof Fund" });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "actual",
        apiCategoryId: "cat-gone",
        apiCategoryName: "Roof",
      });
      const write = vi.fn().mockResolvedValue(undefined);
      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("actual");
      vi.mocked(getClientForService).mockResolvedValueOnce(
        goalClient(
          write,
          serviceError(
            "Actual",
            "An item is linked to a category that no longer exists in Actual.",
            "orphaned-link",
          ),
        ) as unknown as BudgetAPIClient,
      );

      const err = await ctx.caller.savings
        .pushContributionsToApi()
        .catch((e: unknown) => e);
      expect(userMessageFor(err)).toBe(
        '"Roof Fund" is linked to a category that no longer exists in Actual. Unlink it on the Savings page. Then link it again. Nothing was changed.',
      );
      expect(write).not.toHaveBeenCalled();
    } finally {
      ctx.cleanup();
    }
  });

  it("a transient error is counted as `failed` and reported, never read as 'nothing to push'", async () => {
    const ctx = await createTestCaller();
    try {
      const { profileId } = seedStandardDataset(ctx.db);
      const goalId = seedSavingsGoal(ctx.db, {
        name: "Synced Goal",
        isApiSyncEnabled: true,
        apiCategoryId: "cat-network-fail",
        isEmergencyFund: false,
      });
      seedSavingsGoalAllocation(ctx.db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await ctx.caller.savings.linkGoalToApi({
        goalId,
        service: "ynab",
        apiCategoryId: "cat-network-fail",
        apiCategoryName: "Synced Goal",
      });

      vi.mocked(getActiveBudgetApi).mockResolvedValueOnce("ynab");
      vi.mocked(getClientForService).mockResolvedValueOnce(
        goalClient(
          vi.fn().mockRejectedValue(
            Object.assign(new BudgetApiError("network blip", "network", null), {
              service: "YNAB",
            }),
          ),
        ) as unknown as BudgetAPIClient,
      );

      const result = await ctx.caller.savings.pushContributionsToApi();
      expect(result).toEqual({
        pushed: 0,
        skippedUnsupported: 0,
        failed: 1,
        failureMessage: "Ledgr couldn't reach YNAB — try again.",
        service: "ynab",
      });
    } finally {
      ctx.cleanup();
    }
  });
});
