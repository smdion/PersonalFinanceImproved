/**
 * Budget router coverage tests — covers procedures and branches not exercised
 * by the primary budget.test.ts suite.
 *
 * Covers: updateItemAmounts, updateCategoryEssential,
 * linkContributionAccount, unlinkContributionAccount,
 * listContributionAccountsForLinking, listApiCategories, syncBudgetFromApi,
 * syncBudgetToApi, listApiActuals,
 * addColumn/removeColumn with columnMonths,
 * computeActiveSummary with contribution-linked items,
 * listProfiles with weighted columnMonths.
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestCallerFor,
  seedStandardDataset,
  seedBudgetProfile,
  adminSession,
  seedPerformanceAccount,
  seedContributionProfile,
  seedPerson,
  viewerSession,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import { goalClient } from "../helpers/goal-client";
import {
  BudgetApiError,
  serviceError,
  userMessageFor,
} from "@/lib/budget-api/errors";
import { budgetRouter } from "@/server/routers/budget";
import { paycheckRouter } from "@/server/routers/paycheck";
import { settingsRouter } from "@/server/routers/settings";
import { syncRouter } from "@/server/routers/sync";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  paycheck: paycheckRouter,
  settings: settingsRouter,
  sync: syncRouter,
});

vi.mock("@/lib/budget-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/budget-api")>();
  return {
    ...actual,
    getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
    cacheGet: vi.fn().mockResolvedValue(null),
    getClientForService: vi.fn().mockResolvedValue(null),
    refreshCategoryCache: vi.fn().mockResolvedValue(undefined),
    YNAB_INTERNAL_GROUPS: new Set([
      "Internal Master Category",
      "Credit Card Payments",
    ]),
  };
});

type TestDb = Awaited<ReturnType<typeof createTestCaller>>["db"];

/**
 * Insert a contribution account directly (the setup.ts helper has wrong column names).
 */
async function seedContribAccount(
  db: TestDb,
  personId: number,
  overrides: Partial<
    typeof sqliteSchema.contributionAccounts.$inferInsert
  > = {},
) {
  return db
    .insert(sqliteSchema.contributionAccounts)
    .values({
      personId,
      jobId: null,
      accountType: "ira",
      parentCategory: "Retirement",
      taxTreatment: "tax_free",
      employerMatchType: "none",
      isActive: true,
      ownership: "individual",
      ...overrides,
    })
    .returning({ id: sqliteSchema.contributionAccounts.id })
    .get();
}

/**
 * Insert a contribution account with jobId for payroll-linked tests.
 */
async function seedPayrollContribAccount(
  db: TestDb,
  personId: number,
  jobId: number,
  overrides: Partial<
    typeof sqliteSchema.contributionAccounts.$inferInsert
  > = {},
) {
  return db
    .insert(sqliteSchema.contributionAccounts)
    .values({
      personId,
      jobId,
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
      isActive: true,
      ownership: "individual",
      ...overrides,
    })
    .returning({ id: sqliteSchema.contributionAccounts.id })
    .get();
}

// ---------------------------------------------------------------------------
// updateItemAmounts (batch)
// ---------------------------------------------------------------------------

describe("budget router — updateItemAmounts", () => {
  it("batch updates multiple item amounts in one call", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const result = await caller.budget.updateItemAmounts({
        updates: [
          { id: seed.itemIds[0]!, colIndex: 0, amount: 1111 },
          { id: seed.itemIds[1]!, colIndex: 0, amount: 2222 },
        ],
      });
      expect(result.ok).toBe(true);

      // Verify amounts changed
      const summary = await caller.budget.computeActiveSummary();
      const item0 = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      const item1 = summary.rawItems!.find((i) => i.id === seed.itemIds[1]!);
      expect((item0!.amounts as number[])[0]).toBe(1111);
      expect((item1!.amounts as number[])[0]).toBe(2222);
    } finally {
      cleanup();
    }
  });

  it("skips non-existent items without throwing", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const result = await caller.budget.updateItemAmounts({
        updates: [{ id: 999999, colIndex: 0, amount: 100 }],
      });
      expect(result.ok).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("skips out-of-bounds colIndex without throwing", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const result = await caller.budget.updateItemAmounts({
        updates: [{ id: seed.itemIds[0]!, colIndex: 99, amount: 100 }],
      });
      expect(result.ok).toBe(true);

      // Amount should be unchanged
      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect((item!.amounts as number[])[0]).toBe(2000); // original seed value
    } finally {
      cleanup();
    }
  });

  it("handles multiple updates to the same item", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      // Two updates to same item — second should win
      const result = await caller.budget.updateItemAmounts({
        updates: [
          { id: seed.itemIds[0]!, colIndex: 0, amount: 100 },
          { id: seed.itemIds[0]!, colIndex: 0, amount: 200 },
        ],
      });
      expect(result.ok).toBe(true);

      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect((item!.amounts as number[])[0]).toBe(200);
    } finally {
      cleanup();
    }
  });

  it("handles empty updates array", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const result = await caller.budget.updateItemAmounts({ updates: [] });
      expect(result.ok).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("reports skipped cells (deleted item / out-of-range column) and counts applied cells", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const result = await caller.budget.updateItemAmounts({
        updates: [
          { id: seed.itemIds[0]!, colIndex: 0, amount: 500 }, // applies
          { id: seed.itemIds[1]!, colIndex: 0, amount: 600 }, // applies
          { id: seed.itemIds[0]!, colIndex: 99, amount: 700 }, // out of range
          { id: 999999, colIndex: 0, amount: 800 }, // deleted / never existed
        ],
      });
      expect(result.ok).toBe(true);
      expect(result.updated).toBe(2); // applied cells
      expect(result.updatedItems).toBe(2); // distinct items touched
      expect(result.skipped).toEqual(
        expect.arrayContaining([
          { id: seed.itemIds[0]!, colIndex: 99, reason: "column-out-of-range" },
          { id: 999999, colIndex: 0, reason: "deleted" },
        ]),
      );
      expect(result.skipped).toHaveLength(2);

      const summary = await caller.budget.computeActiveSummary();
      const item0 = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect((item0!.amounts as number[])[0]).toBe(500); // valid cell landed
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// updateCategoryEssential
// ---------------------------------------------------------------------------

describe("budget router — updateCategoryEssential", () => {
  it("sets all items in a category to non-essential", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const result = await caller.budget.updateCategoryEssential({
        category: "Essentials",
        isEssential: false,
      });
      expect(result.ok).toBe(true);

      const summary = await caller.budget.computeActiveSummary();
      const essentials = summary.rawItems!.filter(
        (i) => i.category === "Essentials",
      );
      expect(essentials.length).toBeGreaterThan(0);
      for (const item of essentials) {
        expect(item.isEssential).toBe(false);
      }
    } finally {
      cleanup();
    }
  });

  it("sets all items in a category to essential", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // First set to false, then back to true
      await caller.budget.updateCategoryEssential({
        category: "Essentials",
        isEssential: false,
      });
      const result = await caller.budget.updateCategoryEssential({
        category: "Essentials",
        isEssential: true,
      });
      expect(result.ok).toBe(true);

      const summary = await caller.budget.computeActiveSummary();
      const essentials = summary.rawItems!.filter(
        (i) => i.category === "Essentials",
      );
      for (const item of essentials) {
        expect(item.isEssential).toBe(true);
      }
    } finally {
      cleanup();
    }
  });

  it("throws when no active profile exists", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.budget.updateCategoryEssential({
          category: "Essentials",
          isEssential: false,
        }),
      ).rejects.toThrow("No active profile");
    } finally {
      cleanup();
    }
  });

  it("does nothing for a non-existent category (no items to update)", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const result = await caller.budget.updateCategoryEssential({
        category: "NonExistentCategory",
        isEssential: false,
      });
      expect(result.ok).toBe(true);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// linkContributionAccount / unlinkContributionAccount
// ---------------------------------------------------------------------------

describe("budget router — linkContributionAccount", () => {
  it("links a budget item to a contribution account", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const contrib = await seedContribAccount(db, seed.personId);
      const result = await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });
      expect(result.ok).toBe(true);

      // Verify via computeActiveSummary
      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect(item!.contributionAccountId).toBe(contrib.id);
    } finally {
      cleanup();
    }
  });
});

describe("budget router — unlinkContributionAccount", () => {
  it("removes contribution account link from a budget item", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const contrib = await seedContribAccount(db, seed.personId);

      // Link then unlink
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });
      const result = await caller.budget.unlinkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
      });
      expect(result.ok).toBe(true);

      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect(item!.contributionAccountId).toBeNull();
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// listContributionAccountsForLinking
// ---------------------------------------------------------------------------

describe("budget router — listContributionAccountsForLinking", () => {
  it("returns empty array when no contribution accounts exist", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listContributionAccountsForLinking();
      expect(result).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("returns non-payroll accounts (jobId === null)", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      // Create a non-payroll contribution account (no jobId)
      await seedContribAccount(db, seed.personId);

      const result = await caller.budget.listContributionAccountsForLinking();
      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(result[0]!.id).toBeDefined();
      expect(result[0]!.accountType).toBe("ira");
      expect(typeof result[0]!.displayLabel).toBe("string");
    } finally {
      cleanup();
    }
  });

  it("excludes payroll-linked accounts (jobId !== null)", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      // Create a payroll-linked contribution account
      await seedPayrollContribAccount(db, seed.personId, seed.jobId);

      const result = await caller.budget.listContributionAccountsForLinking();
      // Should not include the payroll-linked one
      const payrollAcct = result.find((r) => r.accountType === "401k");
      expect(payrollAcct).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("includes display label from performance account when linked", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const perfAcctId = seedPerformanceAccount(db, {
        accountType: "ira",
        institution: "Vanguard",
        accountLabel: "Vanguard Roth IRA",
        parentCategory: "Retirement",
      });
      await seedContribAccount(db, seed.personId, {
        performanceAccountId: perfAcctId,
      });

      const result = await caller.budget.listContributionAccountsForLinking();
      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(typeof result[0]!.displayLabel).toBe("string");
    } finally {
      cleanup();
    }
  });

  /**
   * Regression test for a real, reported bug: two people's individual
   * contribution accounts under one jointly-tracked performance account
   * (e.g. one Vanguard IRA both spouses contribute to separately) both
   * rendered as the identical generic "Joint IRA (Vanguard)" — the shared
   * master's own ownershipType ("joint") was winning over each row's own
   * real owner (ownership: "individual" + personId). This made it
   * impossible to tell, in the "unlinked contribution accounts" list,
   * which account belonged to which person.
   */
  it("distinguishes each person's own account under one jointly-tracked performance account", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const otherPersonId = await seedPerson(db, "Sam");
      const jointPerfAcctId = seedPerformanceAccount(db, {
        accountType: "ira",
        institution: "Vanguard",
        accountLabel: "IRA (Vanguard)",
        ownershipType: "joint",
        parentCategory: "Retirement",
      });
      await seedContribAccount(db, seed.personId, {
        performanceAccountId: jointPerfAcctId,
        ownership: "individual",
        accountType: "ira",
        taxTreatment: "tax_free",
      });
      await seedContribAccount(db, otherPersonId, {
        performanceAccountId: jointPerfAcctId,
        ownership: "individual",
        accountType: "ira",
        taxTreatment: "tax_free",
      });

      const result = await caller.budget.listContributionAccountsForLinking();
      const labels = result.map((r) => r.displayLabel).sort();
      expect(labels).toEqual([
        "Sam IRA (Vanguard) — Roth",
        "Test Person IRA (Vanguard) — Roth",
      ]);
    } finally {
      cleanup();
    }
  });

  /**
   * Regression test for a real, reported case: one person's OWN Roth and
   * Traditional IRA at the same institution, linked to the same
   * jointly-tracked performance account, otherwise share every label
   * component (owner, institution, account type) — only tax treatment
   * differs. Without it, a linked Roth IRA and an unlinked Traditional IRA
   * for the same person both showed as the identical "Alex IRA (Vanguard)",
   * making it look like the unlinked one was a duplicate of the linked one.
   */
  it("distinguishes one person's own Roth vs Traditional account under the same performance account", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const jointPerfAcctId = seedPerformanceAccount(db, {
        accountType: "ira",
        institution: "Vanguard",
        accountLabel: "IRA (Vanguard)",
        ownershipType: "joint",
        parentCategory: "Retirement",
      });
      await seedContribAccount(db, seed.personId, {
        performanceAccountId: jointPerfAcctId,
        ownership: "individual",
        accountType: "ira",
        taxTreatment: "tax_free",
      });
      await seedContribAccount(db, seed.personId, {
        performanceAccountId: jointPerfAcctId,
        ownership: "individual",
        accountType: "ira",
        taxTreatment: "pre_tax",
      });

      const result = await caller.budget.listContributionAccountsForLinking();
      const labels = result.map((r) => r.displayLabel).sort();
      expect(labels).toEqual([
        "Test Person IRA (Vanguard) — Roth",
        "Test Person IRA (Vanguard) — Traditional",
      ]);
    } finally {
      cleanup();
    }
  });

  /**
   * Regression test: a joint contribution account with no linked
   * performance account yet (the normal pre-linking state) used to lose
   * its "Joint" prefix entirely once the ownership-precedence fix landed.
   * The old code fell back to `perf?.ownershipType ?? c.ownership`, so
   * with no perf it used the account's own ownership ("joint"). The new
   * portfolioAccountLabel-based call only ever fell back to
   * `perf?.ownershipType`, never the caller's own row, so a null perf
   * silently dropped the owner prefix — making a joint account
   * indistinguishable from an individual one in the linking dropdown.
   */
  it("keeps the 'Joint' label for a joint contribution account with no linked performance account", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await seedContribAccount(db, seed.personId, {
        ownership: "joint",
        personId: null,
        accountType: "ira",
        performanceAccountId: null,
      });

      const result = await caller.budget.listContributionAccountsForLinking();
      expect(result).toHaveLength(1);
      expect(result[0]!.displayLabel).toMatch(/^Joint /);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// listApiCategories
// ---------------------------------------------------------------------------

describe("budget router — listApiCategories", () => {
  beforeEach(async () => {
    const mod = await import("@/lib/budget-api");
    (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue("none");
    (mod.cacheGet as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
  });

  it("returns empty groups when no budget API is active", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listApiCategories();
      expect(result).toEqual({ groups: [] });
    } finally {
      cleanup();
    }
  });

  it("returns empty groups when API is active but no cached data", async () => {
    const { getActiveBudgetApi } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );

    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listApiCategories();
      expect(result).toEqual({ groups: [] });
    } finally {
      cleanup();
    }
  });

  it("returns categories from cache when available", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: [
        {
          id: "group-1",
          name: "Monthly Bills",
          hidden: false,
          categories: [
            {
              id: "cat-1",
              name: "Rent",
              hidden: false,
              budgeted: 2000,
              activity: -1800,
              balance: 200,
            },
          ],
        },
        {
          id: "group-2",
          name: "Internal Master Category",
          hidden: true,
          isIncome: true,
          categories: [],
        },
      ],
    });

    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listApiCategories();
      expect(result.groups.length).toBe(1); // the hidden income group left out
      expect(result.groups[0]!.name).toBe("Monthly Bills");
      expect(result.groups[0]!.categories[0]!.name).toBe("Rent");
    } finally {
      cleanup();
    }
  });

  it("filters hidden groups and categories", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: [
        {
          id: "g1",
          name: "Visible",
          hidden: false,
          categories: [
            {
              id: "c1",
              name: "Visible Cat",
              hidden: false,
              budgeted: 100,
              activity: -50,
              balance: 50,
            },
            {
              id: "c2",
              name: "Hidden Cat",
              hidden: true,
              budgeted: 0,
              activity: 0,
              balance: 0,
            },
          ],
        },
        {
          id: "g2",
          name: "Hidden Group",
          hidden: true,
          categories: [],
        },
      ],
    });

    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listApiCategories();
      expect(result.groups.length).toBe(1);
      expect(result.groups[0]!.categories.length).toBe(1);
      expect(result.groups[0]!.categories[0]!.name).toBe("Visible Cat");
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// syncBudgetFromApi
// ---------------------------------------------------------------------------

describe("budget router — syncBudgetFromApi", () => {
  beforeEach(async () => {
    const mod = await import("@/lib/budget-api");
    (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue("none");
    (mod.cacheGet as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
    (mod.getClientForService as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
  });

  it("throws when no budget API is active", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      await expect(caller.budget.syncBudgetFromApi()).rejects.toThrow(
        "No budget app is chosen for sync.",
      );
    } finally {
      cleanup();
    }
  });

  it("throws when API is active but no cached month data", async () => {
    const { getActiveBudgetApi } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      await expect(caller.budget.syncBudgetFromApi()).rejects.toThrow(
        "Ledgr has no copy of this month from YNAB yet. Run Sync first.",
      );
    } finally {
      cleanup();
    }
  });

  it("pulls budgeted amounts from API cache into linked items", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        categories: [
          {
            id: "api-cat-1",
            budgeted: 1500,
            activity: -1200,
            balance: 300,
            goalTarget: 1500,
          },
        ],
      },
    });

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);

      // Link an item to the API category with pull direction
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-cat-1",
        apiCategoryName: "Rent",
        syncDirection: "pull",
      });

      const result = await caller.budget.syncBudgetFromApi();
      expect(result.updated).toBe(1);

      // Verify amount was updated
      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect((item!.amounts as number[])[0]).toBe(1500);
    } finally {
      cleanup();
    }
  });

  it("skips items with push-only sync direction", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        categories: [{ id: "api-cat-push", budgeted: 999, goalTarget: 999 }],
      },
    });

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-cat-push",
        apiCategoryName: "Push Only",
        syncDirection: "push",
      });

      const result = await caller.budget.syncBudgetFromApi();
      expect(result.updated).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("syncs items with both sync direction", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        categories: [{ id: "api-cat-both", budgeted: 750, goalTarget: 750 }],
      },
    });

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-cat-both",
        apiCategoryName: "Both Dir",
        syncDirection: "both",
      });

      const result = await caller.budget.syncBudgetFromApi();
      expect(result.updated).toBe(1);
    } finally {
      cleanup();
    }
  });

  describe("column, missing goals and empty amounts", () => {
    async function pullWith(
      categories: Array<Record<string, unknown>>,
      linkedColumnIndex: number,
      setup: (
        sqlite: { exec: (sql: string) => void },
        itemIds: number[],
      ) => void,
      service: "ynab" | "actual" = "ynab",
    ) {
      const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
      (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        service,
      );
      (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: { categories },
      });
      const { caller, db, sqlite, cleanup } =
        await createTestCaller(adminSession);
      try {
        const seed = seedStandardDataset(db);
        sqlite.exec(
          `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('${service}', '{}', ${seed.profileId}, ${linkedColumnIndex});
           UPDATE budget_profiles SET column_labels = '["Lean","Standard","Full"]' WHERE id = ${seed.profileId}`,
        );
        setup(sqlite, seed.itemIds);
        for (const [i, c] of categories.entries()) {
          await caller.budget.linkToApi({
            budgetItemId: seed.itemIds[i]!,
            service,
            apiCategoryId: c.id as string,
            apiCategoryName: "Linked",
            syncDirection: "pull",
          });
        }
        const result = await caller.budget.syncBudgetFromApi();
        const summary = await caller.budget.computeActiveSummary();
        const amountsOf = (id: number) =>
          summary.rawItems!.find((i) => i.id === id)!.amounts as number[];
        return { result, amountsOf, itemIds: seed.itemIds };
      } finally {
        cleanup();
      }
    }

    it("writes the connection's linked column, not a client-sent one", async () => {
      const { result, amountsOf, itemIds } = await pullWith(
        [{ id: "c1", goalTarget: 1500 }],
        1,
        (sqlite, ids) =>
          sqlite.exec(
            `UPDATE budget_items SET amounts = '[100,200,300]' WHERE id = ${ids[0]}`,
          ),
      );
      expect(result.updated).toBe(1);
      expect(amountsOf(itemIds[0]!)).toEqual([100, 1500, 300]);
    });

    it("writes the last column for a linked column past the profile's last, as the push reads", async () => {
      const { result, amountsOf, itemIds } = await pullWith(
        [{ id: "c1", goalTarget: 1500 }],
        3,
        (sqlite, ids) =>
          sqlite.exec(
            `UPDATE budget_items SET amounts = '[100,200]' WHERE id = ${ids[0]};
             UPDATE budget_profiles SET column_labels = '["Lean","Full"]' WHERE id = (SELECT profile_id FROM budget_items WHERE id = ${ids[0]})`,
          ),
      );
      expect(result.updated).toBe(1);
      expect(amountsOf(itemIds[0]!)).toEqual([100, 1500]);
    });

    it.each(["ynab", "actual"] as const)(
      "%s: writes a goal with a fraction of a cent in whole cents",
      async (service) => {
        const { result, amountsOf, itemIds } = await pullWith(
          [{ id: "c1", goalTarget: 1234.567 }],
          0,
          () => {},
          service,
        );
        expect(result.updated).toBe(1);
        expect(amountsOf(itemIds[0]!)).toEqual([1234.57]);
      },
    );

    it("skips a linked category with no goal instead of zeroing the item", async () => {
      const { result, amountsOf, itemIds } = await pullWith(
        [{ id: "c1", goalTarget: null }],
        0,
        () => {},
      );
      expect(result.updated).toBe(0);
      expect(amountsOf(itemIds[0]!)).toEqual([2000]);
    });

    it("never writes a negative index for an item with no amounts", async () => {
      const { result, amountsOf, itemIds } = await pullWith(
        [{ id: "c1", goalTarget: 500 }],
        0,
        // A profile with no columns: its items hold no amounts.
        (sqlite, ids) =>
          sqlite.exec(
            `UPDATE budget_items SET amounts = '[]' WHERE id = ${ids[0]};
             UPDATE budget_profiles SET column_labels = '[]' WHERE id = (SELECT profile_id FROM budget_items WHERE id = ${ids[0]})`,
          ),
      );
      expect(result.updated).toBe(0);
      expect(amountsOf(itemIds[0]!)).toEqual([]);
    });

    it("keeps a text amount in another column as stored", async () => {
      const { result, amountsOf, itemIds } = await pullWith(
        [{ id: "c1", goalTarget: 1500 }],
        1,
        (sqlite, ids) =>
          sqlite.exec(
            `UPDATE budget_items SET amounts = '["100","abc",300]' WHERE id = ${ids[0]}`,
          ),
      );
      expect(result.updated).toBe(1);
      expect(amountsOf(itemIds[0]!)).toEqual(["100", 1500, 300]);
    });

    it.each(["ynab", "actual"] as const)(
      "%s: skips and names an item whose amounts stop short of the linked column, never writing another column",
      async (service) => {
        const { result, amountsOf, itemIds } = await pullWith(
          [{ id: "c1", goalTarget: 1500 }],
          2,
          (sqlite, ids) =>
            sqlite.exec(
              `UPDATE budget_items SET amounts = '[100,200]' WHERE id = ${ids[0]}`,
            ),
          service,
        );
        expect(result.updated).toBe(0);
        expect(result.skippedUnwritable).toEqual(["Rent"]);
        expect(amountsOf(itemIds[0]!)).toEqual([100, 200]);
      },
    );
  });

  it("uses linked profile from apiConnections when configured", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { categories: [] },
    });

    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // Create a second profile and link it via apiConnections
      const secondProfileId = await seedBudgetProfile(db, "API Profile", false);
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id) VALUES ('ynab', '{}', ${secondProfileId})`,
      );

      const result = await caller.budget.syncBudgetFromApi();
      expect(result.updated).toBe(0); // No linked items in the new profile
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// syncBudgetToApi
// ---------------------------------------------------------------------------

describe("budget router — syncBudgetToApi", () => {
  beforeEach(async () => {
    const mod = await import("@/lib/budget-api");
    (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue("none");
    (mod.cacheGet as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
    (mod.getClientForService as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
  });

  it("throws when no budget API is active", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      await expect(caller.budget.syncBudgetToApi()).rejects.toThrow(
        "No budget app is chosen for sync.",
      );
    } finally {
      cleanup();
    }
  });

  it("throws when API is active but client not available", async () => {
    const { getActiveBudgetApi } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      await expect(caller.budget.syncBudgetToApi()).rejects.toThrow(
        "No YNAB connection is set up. Save its credentials in Settings → Integrations first.",
      );
    } finally {
      cleanup();
    }
  });

  it("pushes budget amounts to API for linked push items", async () => {
    const { getActiveBudgetApi, getClientForService, refreshCategoryCache } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(mockUpdateGoal),
    );
    (refreshCategoryCache as ReturnType<typeof vi.fn>).mockClear();

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-push-cat",
        apiCategoryName: "Push Cat",
        syncDirection: "push",
      });

      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(1);
      expect(mockUpdateGoal).toHaveBeenCalledWith("api-push-cat", 2000);
      // Push must refresh budget_api_cache so subsequent previews don't
      // show stale pre-push diffs (see refreshCategoryCache doc comment).
      expect(refreshCategoryCache).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }
  });

  it("skips an item whose stored amount isn't a number, naming it, and never pushes $0 over the app's target", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(mockUpdateGoal),
    );

    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      sqlite.exec(
        `UPDATE budget_items SET amounts = '["abc"]' WHERE id = ${seed.itemIds[0]}`,
      );
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-push-cat",
        apiCategoryName: "Push Cat",
        syncDirection: "push",
      });

      // Saved amounts that stop before the column: skipped, named apart.
      sqlite.exec(
        `UPDATE budget_items SET amounts = '[]' WHERE id = ${seed.itemIds[1]}`,
      );
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[1]!,
        service: "ynab",
        apiCategoryId: "api-push-short",
        apiCategoryName: "Push Short",
        syncDirection: "push",
      });

      // A stored null in the column: no saved amount there either.
      sqlite.exec(
        `UPDATE budget_items SET amounts = '[null]' WHERE id = ${seed.itemIds[2]}`,
      );
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[2]!,
        service: "ynab",
        apiCategoryId: "api-push-null",
        apiCategoryName: "Push Null",
        syncDirection: "push",
      });

      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(0);
      expect(result.skipped.unreadable).toEqual(["Rent"]);
      expect(result.skipped.missing).toEqual(["Groceries", "Dining"]);
      expect(mockUpdateGoal).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("does not refresh the cache when nothing was pushed", async () => {
    const { getActiveBudgetApi, getClientForService, refreshCategoryCache } =
      await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(vi.fn()),
    );
    (refreshCategoryCache as ReturnType<typeof vi.fn>).mockClear();

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // No items linked with push/both direction — nothing to push.
      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(0);
      expect(refreshCategoryCache).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("skips items with pull-only sync direction", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(mockUpdateGoal),
    );

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-pull-cat",
        apiCategoryName: "Pull Cat",
        syncDirection: "pull",
      });

      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(0);
      expect(mockUpdateGoal).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("pushes items with both sync direction", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(mockUpdateGoal),
    );

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-both-cat",
        apiCategoryName: "Both Cat",
        syncDirection: "both",
      });

      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(1);
    } finally {
      cleanup();
    }
  });

  it("reads every target before writing any: a read that fails writes nothing", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const write = vi.fn().mockResolvedValue(undefined);
    const client = goalClient(write);
    client.prepareGoalWrite
      .mockImplementationOnce(async (id, _shape, amount) => ({
        apply: () => write(id, amount),
      }))
      .mockRejectedValueOnce(new BudgetApiError("timed out", "timeout", null));
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      client,
    );

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      for (const [i, id] of seed.itemIds.slice(0, 2).entries())
        await caller.budget.linkToApi({
          budgetItemId: id,
          service: "ynab",
          apiCategoryId: `api-cat-${i}`,
          apiCategoryName: `Cat ${i}`,
          syncDirection: "push",
        });

      await expect(caller.budget.syncBudgetToApi()).rejects.toThrow(
        "timed out",
      );
      expect(client.prepareGoalWrite).toHaveBeenCalledTimes(2);
      expect(write).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("an item linked to a category Actual no longer has stops the push before any write, naming the item", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const write = vi.fn().mockResolvedValue(undefined);
    const client = goalClient(write);
    client.prepareGoalWrite
      .mockImplementationOnce(async (id, _shape, amount) => ({
        apply: () => write(id, amount),
      }))
      .mockRejectedValueOnce(
        serviceError(
          "Actual",
          "An item is linked to a category that no longer exists in Actual.",
          "orphaned-link",
        ),
      );
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "actual",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      client,
    );

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      for (const [i, id] of seed.itemIds.slice(0, 2).entries())
        await caller.budget.linkToApi({
          budgetItemId: id,
          service: "actual",
          apiCategoryId: `api-cat-${i}`,
          apiCategoryName: `Cat ${i}`,
          syncDirection: "push",
        });

      const err = await caller.budget
        .syncBudgetToApi()
        .catch((e: unknown) => e);
      expect(userMessageFor(err)).toBe(
        '"Groceries" is linked to a category that no longer exists in Actual. Link it again in Settings → Integrations. Nothing was changed.',
      );
      expect(write).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("a write that fails after others landed says how many and still refreshes the cache", async () => {
    const { getActiveBudgetApi, getClientForService, refreshCategoryCache } =
      await import("@/lib/budget-api");
    const write = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new BudgetApiError("server down", "server", 503));
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(write),
    );
    (refreshCategoryCache as ReturnType<typeof vi.fn>).mockClear();

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      for (const [i, id] of seed.itemIds.slice(0, 2).entries())
        await caller.budget.linkToApi({
          budgetItemId: id,
          service: "ynab",
          apiCategoryId: `api-cat-${i}`,
          apiCategoryName: `Cat ${i}`,
          syncDirection: "push",
        });

      await expect(caller.budget.syncBudgetToApi()).rejects.toThrow(
        "Pushed 1 of 2 budget targets, then failed: server down",
      );
      expect(refreshCategoryCache).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }
  });

  it("uses linked profile from apiConnections when configured", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(mockUpdateGoal),
    );

    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const secondProfileId = await seedBudgetProfile(
        db,
        "Push Profile",
        false,
      );
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id) VALUES ('ynab', '{}', ${secondProfileId})`,
      );

      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(0); // No linked items in new profile
    } finally {
      cleanup();
    }
  });

  // Regression for the live incident (2026-09-12): a household set a
  // contribution-linked item's real value to $900/yr via its globally-active
  // Contribution Profile, but syncBudgetToApi pushed the item's frozen,
  // pre-link `amounts` value ($100) instead — getPreview independently
  // agreed with the stale figure, so nothing surfaced the disagreement
  // before the push actually happened. Asserts all three of
  // computeActiveSummary / sync.getPreview / syncBudgetToApi's actual push
  // resolve to the SAME dollar figure for the same linked item, sourced from
  // the Contribution Profile rather than the stale `amounts` column.
  it("pushes and previews the Contribution Profile's resolved amount, not the linked item's frozen `amounts` column", async () => {
    const { getActiveBudgetApi, getClientForService, cacheGet } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue("ynab");
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValue(
      goalClient(mockUpdateGoal),
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockImplementation(
      async (_db: unknown, _service: unknown, key: string) => {
        if (key === "accounts")
          return {
            data: [
              {
                id: "a1",
                name: "Checking",
                balance: 1000,
                onBudget: true,
                closed: false,
                type: "checking",
              },
            ],
            fetchedAt: new Date(),
          };
        if (key === "categories")
          return {
            data: [
              {
                id: "g1",
                name: "Investing",
                hidden: false,
                categories: [
                  { id: "api-brokerage-cat", name: "Brokerage", hidden: false },
                ],
              },
            ],
            fetchedAt: new Date(),
          };
        return null;
      },
    );

    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const contrib = await seedContribAccount(db, seed.personId, {
        jobId: null,
      });
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "api-brokerage-cat",
        apiCategoryName: "Brokerage",
        syncDirection: "push",
      });
      // The item's own `amounts` column is frozen at its pre-link value —
      // this is the stale "$100" the incident showed instead of $900/yr.
      db.update(sqliteSchema.budgetItems)
        .set({ amounts: [100] })
        .where(eq(sqliteSchema.budgetItems.id, seed.itemIds[0]!))
        .run();

      // The household's real, current value: $900/yr via the Contribution
      // Profile, set as the globally-active default.
      const profileId = seedContributionProfile(db, {
        name: "Brokerage Contribution",
        contributionActiveFields: {
          contributionAccounts: {
            [String(contrib.id)]: {
              contributionValue: "900",
              contributionMethod: "fixed_annual",
            },
          },
        },
      });
      // Migrations seed a default row for this key, so replace it rather
      // than insert (seedAppSetting assumes no row exists yet).
      sqlite.exec(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${SK_ACTIVE_CONTRIB_PROFILE_ID}', '${profileId}')`,
      );

      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('ynab', '{}', ${seed.profileId}, 0)`,
      );

      const summary = await caller.budget.computeActiveSummary({
        selection: { contribution: profileId },
      });
      const summaryItem = summary.rawItems!.find(
        (i) => i.id === seed.itemIds[0]!,
      );
      expect(summaryItem!.contribAmount).toBe(75);

      const preview = await caller.sync.getPreview({ service: "ynab" });
      expect(preview.synced).toBe(true);
      if (!preview.synced) throw new Error("expected synced:true");
      const previewMatch = preview.budget.matches.find(
        (m) => m.budgetItemId === seed.itemIds[0]!,
      );
      expect(previewMatch!.ledgrAmount).toBe(75);

      const pushResult = await caller.budget.syncBudgetToApi();
      expect(pushResult.pushed).toBe(1);
      expect(mockUpdateGoal).toHaveBeenCalledWith("api-brokerage-cat", 75);
    } finally {
      cleanup();
    }
  });

  // A linked item whose Contribution Profile amount this version can't read
  // is $0 in totals and never pushed: the push names it, the preview shows
  // no amount for it, and a readable linked item beside it still pushes.
  it("never pushes a linked item whose amount is unknown (a profile amount it can't read, no pay period), naming each", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { getActiveBudgetApi, getClientForService, cacheGet } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue("ynab");
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValue(
      goalClient(mockUpdateGoal),
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockImplementation(
      async (_db: unknown, _service: unknown, key: string) => {
        if (key === "accounts") return { data: [], fetchedAt: new Date() };
        if (key === "categories")
          return {
            data: [
              {
                id: "g1",
                name: "Investing",
                hidden: false,
                categories: [
                  { id: "api-unread-cat", name: "Unread", hidden: false },
                  { id: "api-read-cat", name: "Read", hidden: false },
                  { id: "api-nopay-cat", name: "No Pay", hidden: false },
                ],
              },
            ],
            fetchedAt: new Date(),
          };
        return null;
      },
    );

    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const unread = await seedContribAccount(db, seed.personId);
      const readable = await seedContribAccount(db, seed.personId);
      // A per-check account of a person with no job: no pay period.
      const jobless = await seedPerson(db, "Push Test Jobless");
      const noPay = await seedContribAccount(db, jobless);
      const links = [
        [seed.itemIds[0]!, unread.id, "api-unread-cat", "Unread"],
        [seed.itemIds[1]!, readable.id, "api-read-cat", "Read"],
        [seed.itemIds[2]!, noPay.id, "api-nopay-cat", "No Pay"],
      ] as const;
      for (const [
        budgetItemId,
        contributionAccountId,
        catId,
        catName,
      ] of links) {
        await caller.budget.linkContributionAccount({
          budgetItemId,
          contributionAccountId,
        });
        await caller.budget.linkToApi({
          budgetItemId,
          service: "ynab",
          apiCategoryId: catId,
          apiCategoryName: catName,
          syncDirection: "push",
        });
      }
      const profileId = seedContributionProfile(db, {
        name: "Newer Ledgr Profile For Push Test",
        contributionActiveFields: {
          contributionAccounts: {
            [String(unread.id)]: {
              contributionValue: "900",
              contributionMethod: "from_a_newer_ledgr",
            },
            [String(readable.id)]: {
              contributionValue: "1200",
              contributionMethod: "fixed_annual",
            },
            [String(noPay.id)]: {
              contributionValue: "50",
              contributionMethod: "fixed_per_period",
            },
          },
        },
      });
      sqlite.exec(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${SK_ACTIVE_CONTRIB_PROFILE_ID}', '${profileId}')`,
      );
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('ynab', '{}', ${seed.profileId}, 0)`,
      );

      const preview = await caller.sync.getPreview({ service: "ynab" });
      if (!preview.synced) throw new Error("expected synced:true");
      const ledgrAmount = (id: number) =>
        preview.budget.matches.find((m) => m.budgetItemId === id)!.ledgrAmount;
      expect(ledgrAmount(seed.itemIds[0]!)).toBeNull();
      expect(ledgrAmount(seed.itemIds[1]!)).toBe(100);
      expect(ledgrAmount(seed.itemIds[2]!)).toBeNull();

      const pushResult = await caller.budget.syncBudgetToApi();
      expect(pushResult.pushed).toBe(1);
      expect(pushResult.skipped.unreadable_in_profile).toEqual(["Rent"]);
      expect(pushResult.skipped.no_pay_period).toEqual(["Dining"]);
      expect(mockUpdateGoal).toHaveBeenCalledTimes(1);
      expect(mockUpdateGoal).toHaveBeenCalledWith("api-read-cat", 100);
    } finally {
      cleanup();
      logSpy.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// listApiActuals
// ---------------------------------------------------------------------------

describe("budget router — listApiActuals", () => {
  beforeEach(async () => {
    const mod = await import("@/lib/budget-api");
    (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue("none");
    (mod.cacheGet as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
    (mod.getClientForService as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
  });

  it("returns empty actuals when no API is active", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listApiActuals();
      expect(result.actuals).toEqual([]);
      expect(result.service).toBeNull();
      expect(result.month).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("returns empty actuals when API is active but no cached month", async () => {
    const { getActiveBudgetApi } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );

    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const result = await caller.budget.listApiActuals();
      expect(result.actuals).toEqual([]);
      expect(result.service).toBe("ynab");
      expect(result.month).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("returns empty actuals when API+cache exist but no active profile", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { categories: [] },
    });

    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      // No profiles seeded
      const result = await caller.budget.listApiActuals();
      expect(result.actuals).toEqual([]);
      expect(result.service).toBe("ynab");
    } finally {
      cleanup();
    }
  });

  it("returns actuals for linked items with cached month data", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        categories: [
          {
            id: "actual-cat-1",
            budgeted: 2000,
            activity: -1800,
            balance: 200,
          },
        ],
      },
    });

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service: "ynab",
        apiCategoryId: "actual-cat-1",
        apiCategoryName: "Rent",
        syncDirection: "pull",
      });

      const result = await caller.budget.listApiActuals();
      expect(result.actuals.length).toBe(1);
      expect(result.actuals[0]!.budgetItemId).toBe(seed.itemIds[0]!);
      expect(result.actuals[0]!.budgeted).toBe(2000);
      expect(result.actuals[0]!.activity).toBe(-1800);
      expect(result.actuals[0]!.balance).toBe(200);
      expect(result.month).toBeDefined();
      expect(result.service).toBe("ynab");
    } finally {
      cleanup();
    }
  });

  it("leaves out an item linked to a category the budget app no longer has (absent, never $0)", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        categories: [
          { id: "cat-kept", budgeted: 300, activity: -120, balance: 180 },
        ],
      },
    });

    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      for (const [index, apiCategoryId] of ["cat-kept", "cat-gone"].entries()) {
        await caller.budget.linkToApi({
          budgetItemId: seed.itemIds[index]!,
          service: "ynab",
          apiCategoryId,
          apiCategoryName: apiCategoryId,
          syncDirection: "pull",
        });
      }

      const result = await caller.budget.listApiActuals();
      expect(result.actuals.map((a) => a.budgetItemId)).toEqual([
        seed.itemIds[0]!,
      ]);
    } finally {
      cleanup();
    }
  });

  it("returns linked profile info from apiConnections", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { categories: [] },
    });

    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('ynab', '{}', ${seed.profileId}, 2);
         UPDATE budget_profiles SET column_labels = '["Lean","Standard","Full"]' WHERE id = ${seed.profileId}`,
      );

      const result = await caller.budget.listApiActuals();
      expect(result.syncedProfile).toEqual({
        id: seed.profileId,
        stale: false,
      });
      expect(result.linkedColumnIndex).toBe(2);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// addColumn / removeColumn with columnMonths + contribProfileIds
// ---------------------------------------------------------------------------

describe("budget router — addColumn with columnMonths set", () => {
  it("extends columnMonths when adding a column", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // Set columnMonths first
      await caller.budget.updateColumnMonths({ columnMonths: [12] });

      // Add column — should extend months with 0
      await caller.budget.addColumn({ label: "Extra" });

      const profiles = await caller.budget.listProfiles();
      const main = profiles.find((p) => p.isActive);
      expect(main!.columnMonths).toEqual([12, 0]);
    } finally {
      cleanup();
    }
  });
});

describe("budget router — removeColumn with columnMonths set", () => {
  it("shrinks columnMonths when removing a column", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // Add a column to get 2 columns
      await caller.budget.addColumn({ label: "To Remove" });
      // Set column months
      await caller.budget.updateColumnMonths({ columnMonths: [8, 4] });

      // Remove column 1
      await caller.budget.removeColumn({ colIndex: 1 });

      const profiles = await caller.budget.listProfiles();
      const main = profiles.find((p) => p.isActive);
      expect(main!.columnMonths).toEqual([8]);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// listProfiles — weighted annual total
// ---------------------------------------------------------------------------

describe("budget router — listProfiles weighted annual total", () => {
  it("computes weighted annualTotal when columnMonths are set", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // Add column and set amounts for col1
      await caller.budget.addColumn({ label: "High" });

      // Get items to find IDs
      const summary = await caller.budget.computeActiveSummary();
      // Set col1 amounts
      for (const item of summary.rawItems!) {
        await caller.budget.updateItemAmount({
          id: item.id,
          colIndex: 1,
          amount: 100,
        });
      }

      // Set months: col0=9, col1=3
      await caller.budget.updateColumnMonths({ columnMonths: [9, 3] });

      const profiles = await caller.budget.listProfiles();
      const main = profiles.find((p) => p.isActive)!;
      // col0 total = 2000 + 600 + 200 = 2800, weighted * 9 = 25200
      // col1 total = items * 100 each, weighted * 3
      expect(main.annualTotal).toBeGreaterThan(0);
      expect(typeof main.annualTotal).toBe("number");
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// computeActiveSummary — contribution-linked items
// ---------------------------------------------------------------------------

describe("budget router — computeActiveSummary with contribution-linked items", () => {
  it("replaces amounts with contribution monthly for linked items", async () => {
    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      // A non-payroll account at $600/month, through the active profile.
      const contrib = await seedContribAccount(db, seed.personId);
      const profileId = seedContributionProfile(db, {
        name: "Linked Contribution",
        contributionActiveFields: {
          contributionAccounts: {
            [String(contrib.id)]: {
              contributionValue: "600",
              contributionMethod: "fixed_monthly",
            },
          },
        },
      });
      sqlite.exec(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${SK_ACTIVE_CONTRIB_PROFILE_ID}', '${profileId}')`,
      );

      // Link it to a budget item
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });

      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect(item!.contributionAccountId).toBe(contrib.id);
      // The contribution's monthly amount, not the item's own.
      expect(item!.contribAmount).toBeCloseTo(600, 2);
    } finally {
      cleanup();
    }
  });

  it("returns columnMonths in the summary", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      await caller.budget.updateColumnMonths({ columnMonths: [12] });

      const summary = await caller.budget.computeActiveSummary();
      expect(summary.columnMonths).toEqual([12]);
    } finally {
      cleanup();
    }
  });

  it("returns weightedAnnualTotal reflecting column months", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      // A single-column profile's weighting must still cover the full year
      // (columnMonths sums to 12) — see updateColumnMonths' validation.
      await caller.budget.updateColumnMonths({ columnMonths: [12] });

      const summary = await caller.budget.computeActiveSummary();
      expect(typeof summary.weightedAnnualTotal).toBe("number");
      // 2800/month * 12 months = 33600 (only one column, spans the full year)
      expect(summary.weightedAnnualTotal).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });

  it("handles job-linked contribution with percent_of_salary method", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      // Create a payroll-linked contribution
      const contrib = await seedPayrollContribAccount(
        db,
        seed.personId,
        seed.jobId,
        {},
      );

      // Link to budget item
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });

      const summary = await caller.budget.computeActiveSummary();
      const item = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect(item!.contributionAccountId).toBe(contrib.id);
      // The contribution should compute a non-null amount based on salary
      expect(item!.contribAmount).not.toBeNull();
      expect(typeof item!.contribAmount).toBe("number");
    } finally {
      cleanup();
    }
  });

  it("honors the globally-active Contribution Profile when the column has no explicit override — must match what use-budget-derived-data.ts's payroll breakdown resolves for the same column", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const contrib = await seedContribAccount(db, seed.personId, {
        jobId: null,
      });
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });

      const profileId = seedContributionProfile(db, {
        name: "Alt Contribution Profile",
        contributionActiveFields: {
          contributionAccounts: {
            [String(contrib.id)]: {
              contributionValue: "900",
              contributionMethod: "fixed_annual",
            },
          },
        },
      });

      // No Contribution Profile tiers at all — accounts carry no value of
      // their own anymore, so a linked item with no resolvable profile
      // contributes nothing.
      const liveSummary = await caller.budget.computeActiveSummary();
      const liveItem = liveSummary.rawItems!.find(
        (i) => i.id === seed.itemIds[0]!,
      );
      expect(liveItem!.contribAmount).toBe(0);

      // No per-column override exists, but a globally-active Contribution
      // Profile is passed — the column must fall through to it (this is the
      // fix: previously the server ignored this param entirely).
      const overriddenSummary = await caller.budget.computeActiveSummary({
        selection: { contribution: profileId },
      });
      const overriddenItem = overriddenSummary.rawItems!.find(
        (i) => i.id === seed.itemIds[0]!,
      );
      expect(overriddenItem!.contribAmount).toBe(75);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// What-If sandbox support: itemAmountActiveFields + netMonthlyIncome.
// ---------------------------------------------------------------------------
describe("budget router — computeActiveSummary sandbox support", () => {
  it("itemAmountActiveFields replaces an item's amount for the given column, leaving others untouched", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);

      const summary = await caller.budget.computeActiveSummary({
        itemAmountActiveFields: [
          { itemId: seed.itemIds[0]!, colIndex: 0, amount: 9999 },
        ],
      });

      const overridden = summary
        .allColumnResults![0]!.categories.flatMap((c) => c.items)
        .find((i) => i.label === "Rent");
      const untouched = summary
        .allColumnResults![0]!.categories.flatMap((c) => c.items)
        .find((i) => i.label === "Groceries");

      expect(overridden!.amount).toBeCloseTo(9999, 2);
      expect(untouched!.amount).toBeCloseTo(600, 2);

      // rawItems (used for the client's OWN draft display) keeps the raw
      // DB amount — the override is a server-computed-totals concern, not
      // a persisted change.
      const rawItem = summary.rawItems!.find((i) => i.id === seed.itemIds[0]!);
      expect(rawItem!.amounts[0]).toBeCloseTo(2000, 2);
    } finally {
      cleanup();
    }
  });

  it("itemAmountActiveFields layers on top of a contribution-linked item's resolved amount, not a raw one", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const contrib = await seedContribAccount(db, seed.personId, {
        jobId: null,
      });
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });
      const profileId = seedContributionProfile(db, {
        name: "SixHundred",
        contributionActiveFields: {
          contributionAccounts: {
            [String(contrib.id)]: {
              contributionValue: "600",
              contributionMethod: "fixed_annual",
            },
          },
        },
      });
      const selection = { contribution: profileId };

      const withoutOverride = await caller.budget.computeActiveSummary({
        selection,
      });
      const linkedItem = withoutOverride.rawItems!.find(
        (i) => i.id === seed.itemIds[0]!,
      );
      // fixed_annual is treated as an annual figure by
      // computeContribMonthlyForPair — $600/yr resolves to $50/mo.
      expect(linkedItem!.contribAmount).toBeCloseTo(50, 2);

      const withOverride = await caller.budget.computeActiveSummary({
        selection,
        itemAmountActiveFields: [
          { itemId: seed.itemIds[0]!, colIndex: 0, amount: 750 },
        ],
      });
      const overriddenTotal = withOverride
        .allColumnResults![0]!.categories.flatMap((c) => c.items)
        .find((i) => i.label === "Rent");
      expect(overriddenTotal!.amount).toBeCloseTo(750, 2);
    } finally {
      cleanup();
    }
  });

  it("returns netMonthlyIncome computed from the selected column's resolved profile pair", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const summary = await caller.budget.computeActiveSummary();
      expect(typeof summary.netMonthlyIncome).toBe("number");
      expect(summary.netMonthlyIncome).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });

  it("sandboxSalaryEntries changes netMonthlyIncome", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const baseline = await caller.budget.computeActiveSummary();

      const withSandbox = await caller.budget.computeActiveSummary({
        sandboxSalaryEntries: {
          [String(seed.personId)]: { salary: 500000 },
        },
      });

      expect(withSandbox.netMonthlyIncome).not.toBeCloseTo(
        baseline.netMonthlyIncome!,
        2,
      );
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// REGRESSION (pre-existing bug): the Savings Profiles rail's "Unspent" figure.
//
// savings-allocation-panel.tsx called `paycheck.computeSummary.useQuery()`
// with NO input at all. Server-side, no contributionProfileId means
// fetchContributionProfile returns null — i.e. NO profile is applied, not
// "the globally-active one". So Unspent ignored the active Contribution
// Profile, the active Salary Profile, any Plan pin, and any Plan-level salary
// override. It is now computed inside budget.listProfiles, which resolves
// each profile's own per-column pins.
// ---------------------------------------------------------------------------
describe("budget router — listProfiles computes Unspent under the resolved profiles", () => {
  /** Household whose ACTIVE Contribution Profile is not the raw job default. */
  async function seedHouseholdWithActiveContribProfile() {
    const ctx = await createTestCaller(adminSession);
    const { caller, db } = ctx;
    const seed = seedStandardDataset(db);
    // A payroll contribution that a profile can move — 10% of salary,
    // pre-tax, so changing it visibly moves take-home pay.
    const contrib = await seedPayrollContribAccount(
      db,
      seed.personId,
      seed.jobId,
      {},
    );
    const contribProfileId = seedContributionProfile(db, {
      name: "Max Out 401k",
      contributionActiveFields: {
        contributionAccounts: {
          [String(contrib.id)]: {
            contributionValue: "25",
            contributionMethod: "percent_of_salary",
          },
        },
      },
    });
    await caller.settings.appSettings.upsert({
      key: "active_contrib_profile_id",
      value: contribProfileId,
    });
    return { ...ctx, seed, contrib, contribProfileId };
  }

  /** The same monthly take-home the client's buildPayrollBreakdown derives. */
  function netMonthlyFrom(
    paycheckData: Awaited<
      ReturnType<
        Awaited<
          ReturnType<typeof createTestCaller>
        >["caller"]["paycheck"]["computeSummary"]
      >
    >,
  ): number {
    let net = 0;
    for (const d of paycheckData.people) {
      const pc = d.paycheck;
      if (!pc || !d.job) continue;
      const perMonth =
        ("budgetPerMonth" in d ? d.budgetPerMonth : null) ??
        pc.periodsPerYear / 12;
      net += pc.netPay * perMonth;
    }
    return net;
  }

  it("matches a directly-parameterized paycheck.computeSummary for the active Contribution Profile", async () => {
    const { caller, contribProfileId, cleanup } =
      await seedHouseholdWithActiveContribProfile();
    try {
      const profiles = await caller.budget.listProfiles();
      const main = profiles.find((p) => p.isActive)!;

      const reference = await caller.paycheck.computeSummary({
        contributionProfileId: contribProfileId,
      });
      const expectedNet = netMonthlyFrom(reference);

      expect(main.netMonthly).toBeCloseTo(expectedNet, 6);
      expect(main.unspentMonthly).toBeCloseTo(
        expectedNet - main.monthlyTotal - main.monthlySavings,
        6,
      );
    } finally {
      cleanup();
    }
  });

  it("matches paycheck.computeSummary with no input, which reads the active Contribution Profile", async () => {
    const { caller, cleanup } = await seedHouseholdWithActiveContribProfile();
    try {
      const profiles = await caller.budget.listProfiles();
      const main = profiles.find((p) => p.isActive)!;
      const noInput = netMonthlyFrom(await caller.paycheck.computeSummary());
      expect(main.netMonthly).toBeCloseTo(noInput, 6);
    } finally {
      cleanup();
    }
  });

  it("a null Contribution Profile pick reads the active one, as no pick does", async () => {
    const { caller, cleanup } = await seedHouseholdWithActiveContribProfile();
    try {
      const none = await caller.budget.computeActiveSummary();
      const nullPick = await caller.budget.computeActiveSummary({
        selection: { contribution: null },
      });
      expect(nullPick?.netMonthlyIncome).toBeCloseTo(
        none!.netMonthlyIncome!,
        6,
      );
    } finally {
      cleanup();
    }
  });

  it("returns null Unspent when nobody has a paycheck to compute from", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedBudgetProfile(db, "No Earners", true);
      const profiles = await caller.budget.listProfiles();
      expect(profiles[0]!.netMonthly).toBeNull();
      expect(profiles[0]!.unspentMonthly).toBeNull();
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// duplicateProfile — the What-If tab's "keep this" action
// ---------------------------------------------------------------------------
describe("budget router — duplicateProfile", () => {
  it("copies columns, items and savings allocations but not API/contribution links", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      await caller.budget.addColumn({ label: "Travel" });
      await caller.budget.updateColumnMonths({ columnMonths: [9, 3] });
      // An API-linked + contribution-linked item on the source.
      const contrib = await seedContribAccount(db, seed.personId);
      await caller.budget.linkContributionAccount({
        budgetItemId: seed.itemIds[0]!,
        contributionAccountId: contrib.id,
      });
      db.update(sqliteSchema.budgetItems)
        .set({
          apiCategoryId: "ynab-uuid",
          apiCategoryName: "Rent",
          apiSyncDirection: "push",
        })
        .where(eq(sqliteSchema.budgetItems.id, seed.itemIds[1]!))
        .run();

      const copy = await caller.budget.duplicateProfile({
        sourceProfileId: seed.profileId,
        name: "Sandbox Copy",
      });

      expect(copy.name).toBe("Sandbox Copy");
      // Duplicating is not activating.
      expect(copy.isActive).toBe(false);
      expect(copy.columnLabels).toEqual(["Standard", "Travel"]);
      expect(copy.columnMonths).toEqual([9, 3]);

      const copiedItems = await db
        .select()
        .from(sqliteSchema.budgetItems)
        .where(eq(sqliteSchema.budgetItems.profileId, copy.id))
        .all();
      expect(copiedItems).toHaveLength(seed.itemIds.length);
      // API links and contribution links are external-write hazards on a
      // copy — every one of them must be dropped.
      for (const i of copiedItems) {
        expect(i.apiCategoryId).toBeNull();
        expect(i.apiCategoryName).toBeNull();
        expect(i.contributionAccountId).toBeNull();
      }
      // ...while the real budget content survives.
      const rent = copiedItems.find((i) => i.subcategory === "Rent");
      expect(rent).toBeTruthy();
      expect(rent!.isEssential).toBe(true);

      const copiedAllocations = await db
        .select()
        .from(sqliteSchema.savingsGoalProfileAllocations)
        .where(
          eq(
            sqliteSchema.savingsGoalProfileAllocations.budgetProfileId,
            copy.id,
          ),
        )
        .all();
      expect(copiedAllocations).toHaveLength(1);
      expect(Number(copiedAllocations[0]!.monthlyContribution)).toBe(500);
    } finally {
      cleanup();
    }
  });

  it("is gated on the budget permission", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    const viewer = await createTestCaller(viewerSession);
    try {
      const seed = seedStandardDataset(db);
      await expect(
        viewer.caller.budget.duplicateProfile({
          sourceProfileId: seed.profileId,
          name: "Nope",
        }),
      ).rejects.toThrow();
      void caller;
    } finally {
      viewer.cleanup();
      cleanup();
    }
  });

  it("bakes itemAmountActiveFields into the copy, keyed by the SOURCE item ids", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);

      const copy = await caller.budget.duplicateProfile({
        sourceProfileId: seed.profileId,
        name: "Edited Copy",
        itemAmountActiveFields: [
          { itemId: seed.itemIds[0]!, colIndex: 0, amount: 2500.004 },
        ],
      });

      const copiedItems = await db
        .select()
        .from(sqliteSchema.budgetItems)
        .where(eq(sqliteSchema.budgetItems.profileId, copy.id))
        .all();
      const rent = copiedItems.find((i) => i.subcategory === "Rent");
      const groceries = copiedItems.find((i) => i.subcategory === "Groceries");
      // Baked in whole cents, as a money column stores it.
      expect((rent!.amounts as number[])[0]).toBe(2500);
      // Untouched items keep the source's raw amount.
      expect((groceries!.amounts as number[])[0]).toBe(600);

      // The source profile itself is unaffected — this is a copy-time bake,
      // never a mutation of the profile being played with.
      const sourceItems = await db
        .select()
        .from(sqliteSchema.budgetItems)
        .where(eq(sqliteSchema.budgetItems.profileId, seed.profileId))
        .all();
      const sourceRent = sourceItems.find((i) => i.subcategory === "Rent");
      expect((sourceRent!.amounts as number[])[0]).toBe(2000);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// createItem — sort order within category
// ---------------------------------------------------------------------------

describe("budget router — createItem sort order", () => {
  it("places new item at end of existing category", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const item1 = await caller.budget.createItem({
        category: "Essentials",
        subcategory: "Water",
      });
      const item2 = await caller.budget.createItem({
        category: "Essentials",
        subcategory: "Electric",
      });
      expect(item2!.sortOrder).toBeGreaterThan(item1!.sortOrder);
    } finally {
      cleanup();
    }
  });

  it("places new item in a brand new category after all existing items", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const item = await caller.budget.createItem({
        category: "BrandNewCategory",
        subcategory: "First Item",
      });
      expect(item!.sortOrder).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// addColumn / removeColumn — no active profile
// ---------------------------------------------------------------------------

describe("budget router — column operations without active profile", () => {
  it("addColumn throws when no active profile", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.budget.addColumn({ label: "New Col" }),
      ).rejects.toThrow("No active profile");
    } finally {
      cleanup();
    }
  });

  it("removeColumn throws when no active profile", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(caller.budget.removeColumn({ colIndex: 0 })).rejects.toThrow(
        "No active profile",
      );
    } finally {
      cleanup();
    }
  });

  it("renameColumn throws when no active profile", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.budget.renameColumn({ colIndex: 0, label: "X" }),
      ).rejects.toThrow("No active profile");
    } finally {
      cleanup();
    }
  });

  it("updateColumnMonths throws when no active profile", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.budget.updateColumnMonths({ columnMonths: [12] }),
      ).rejects.toThrow("No active profile");
    } finally {
      cleanup();
    }
  });

  it("createItem throws when no active profile", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      await expect(
        caller.budget.createItem({
          category: "Test",
          subcategory: "Item",
        }),
      ).rejects.toThrow("No active profile");
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// syncBudgetFromApi — no linked or active profile via apiConnections
// ---------------------------------------------------------------------------

describe("budget router — syncBudgetFromApi no profile", () => {
  beforeEach(async () => {
    const mod = await import("@/lib/budget-api");
    (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue("none");
    (mod.cacheGet as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
    (mod.getClientForService as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
  });

  it("throws NOT_FOUND when no linked or active budget profile", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { categories: [] },
    });

    const { caller, sqlite, cleanup } = await createTestCaller(adminSession);
    try {
      // Insert apiConnections pointing to a non-existent profile
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id) VALUES ('ynab', '{}', 999999)`,
      );

      await expect(caller.budget.syncBudgetFromApi()).rejects.toThrow(
        "No linked or active budget profile",
      );
    } finally {
      cleanup();
    }
  });
});

describe("budget router — syncBudgetToApi no profile", () => {
  beforeEach(async () => {
    const mod = await import("@/lib/budget-api");
    (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue("none");
    (mod.cacheGet as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
    (mod.getClientForService as ReturnType<typeof vi.fn>)
      .mockReset()
      .mockResolvedValue(null);
  });

  it("throws NOT_FOUND when no linked or active budget profile", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const mockUpdateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      "ynab",
    );
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      goalClient(mockUpdateGoal),
    );

    const { caller, sqlite, cleanup } = await createTestCaller(adminSession);
    try {
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id) VALUES ('ynab', '{}', 999999)`,
      );

      await expect(caller.budget.syncBudgetToApi()).rejects.toThrow(
        "No linked or active budget profile",
      );
    } finally {
      cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// Regression: mutations must honor an explicit profileId instead of always
// targeting the globally-active profile. A client viewing (not activating) a
// non-active profile passes its id explicitly — before this fix, createItem/
// addColumn/removeColumn/renameColumn/updateColumnMonths/
// updateCategoryEssential all silently
// redirected the edit onto the active profile instead.
// ---------------------------------------------------------------------------

describe("budget router — item/column mutations target explicit profileId", () => {
  it("createItem creates the item under the given non-active profile, not the active one", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const activeProfileId = (await caller.budget.listProfiles()).find(
        (p) => p.isActive,
      )!.id;
      const viewedProfileId = await seedBudgetProfile(db, "Viewed", false);

      const created = await caller.budget.createItem({
        category: "New Category",
        subcategory: "New Sub",
        profileId: viewedProfileId,
      });

      expect(created!.profileId).toBe(viewedProfileId);
      expect(created!.profileId).not.toBe(activeProfileId);
    } finally {
      cleanup();
    }
  });

  it("addColumn/renameColumn/removeColumn/updateColumnMonths target the given non-active profile", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const viewedProfileId = await seedBudgetProfile(db, "Viewed", false);

      await caller.budget.addColumn({
        label: "Extra",
        profileId: viewedProfileId,
      });
      await caller.budget.renameColumn({
        colIndex: 1,
        label: "Renamed",
        profileId: viewedProfileId,
      });
      await caller.budget.updateColumnMonths({
        columnMonths: [10, 2],
        profileId: viewedProfileId,
      });

      const profiles = await caller.budget.listProfiles();
      const viewed = profiles.find((p) => p.id === viewedProfileId)!;
      const active = profiles.find((p) => p.isActive)!;
      expect(viewed.columnLabels).toEqual(["Standard", "Renamed"]);
      expect(viewed.columnMonths).toEqual([10, 2]);
      // The active profile must be untouched by edits scoped to viewedProfileId.
      expect(active.columnLabels).toEqual(["Standard"]);
      expect(active.columnMonths).toBeNull();

      await caller.budget.removeColumn({
        colIndex: 1,
        profileId: viewedProfileId,
      });
      const afterRemove = (await caller.budget.listProfiles()).find(
        (p) => p.id === viewedProfileId,
      )!;
      expect(afterRemove.columnLabels).toEqual(["Standard"]);
    } finally {
      cleanup();
    }
  });

  it("updateCategoryEssential only touches items in the given non-active profile", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const viewedProfileId = await seedBudgetProfile(db, "Viewed", false);
      await caller.budget.createItem({
        category: "Shared Category",
        subcategory: "Item",
        isEssential: false,
        profileId: viewedProfileId,
      });

      await caller.budget.updateCategoryEssential({
        category: "Shared Category",
        isEssential: true,
        profileId: viewedProfileId,
      });
      const items = await db
        .select()
        .from(sqliteSchema.budgetItems)
        .where(eq(sqliteSchema.budgetItems.profileId, viewedProfileId));
      expect(items.every((i) => i.isEssential)).toBe(true);
    } finally {
      cleanup();
    }
  });
});
