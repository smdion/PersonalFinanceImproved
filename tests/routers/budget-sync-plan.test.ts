/**
 * The budget page's sync preview is the plan the push and the pull carry
 * out (budget.computeSyncPlan): the profile and column a sync writes, never
 * the viewed ones; a linked item's amount from the Contribution Profile the
 * settings name, as the push reads it; and only what a pull writes. Both
 * budget apps.
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestCallerFor,
  seedBudgetItem,
  seedBudgetProfile,
  seedContributionProfile,
  seedStandardDataset,
  adminSession,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import { goalClient } from "../helpers/goal-client";
import { budgetRouter } from "@/server/routers/budget";
import { budgetApiServiceLabel } from "@/lib/config/display-labels";

const createTestCaller = createTestCallerFor({ budget: budgetRouter });

vi.mock("@/lib/budget-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/budget-api")>();
  return {
    ...actual,
    getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
    cacheGet: vi.fn().mockResolvedValue(null),
    getClientForService: vi.fn().mockResolvedValue(null),
    refreshCategoryCache: vi.fn().mockResolvedValue(undefined),
  };
});

type Caller = Awaited<ReturnType<typeof createTestCaller>>;
type MonthCategory = { id: string; goalTarget: number | null };

/** The budget app `service`, its month's categories (none: no cached
 *  month) and a goal client recording each write. */
async function connect(
  service: "ynab" | "actual",
  categories: MonthCategory[] | null,
) {
  const mod = await import("@/lib/budget-api");
  const write = vi.fn().mockResolvedValue(undefined);
  vi.mocked(mod.getActiveBudgetApi).mockResolvedValue(service);
  vi.mocked(mod.getClientForService).mockResolvedValue(
    goalClient(write) as never,
  );
  vi.mocked(mod.cacheGet).mockImplementation((async (
    _db: unknown,
    _service: unknown,
    key: string,
  ) =>
    key.startsWith("months/") && categories
      ? { data: { categories }, fetchedAt: new Date() }
      : null) as never);
  return write;
}

beforeEach(async () => {
  const mod = await import("@/lib/budget-api");
  vi.mocked(mod.getActiveBudgetApi).mockReset().mockResolvedValue("none");
  vi.mocked(mod.cacheGet).mockReset().mockResolvedValue(null);
  vi.mocked(mod.getClientForService).mockReset().mockResolvedValue(null);
});

describe.each(["ynab", "actual"] as const)("sync plan (%s)", (service) => {
  /** The active profile from seedStandardDataset, and an inactive "Linked"
   *  profile, columns Lean and Full, that the connection links at Full. */
  async function withLinkedProfile(
    run: (ctx: Caller & { linked: number }) => Promise<void>,
  ) {
    const ctx = await createTestCaller(adminSession);
    try {
      seedStandardDataset(ctx.db);
      const linked = await seedBudgetProfile(ctx.db, "Linked", false);
      ctx.sqlite.exec(
        `UPDATE budget_profiles SET column_labels = '["Lean","Full"]' WHERE id = ${linked};
         INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('${service}', '{}', ${linked}, 1)`,
      );
      await run({ ...ctx, linked });
    } finally {
      ctx.cleanup();
    }
  }

  async function linkItem(
    { caller }: Caller,
    budgetItemId: number,
    apiCategoryId: string,
    syncDirection: "push" | "pull",
  ) {
    await caller.budget.linkToApi({
      budgetItemId,
      service,
      apiCategoryId,
      apiCategoryName: apiCategoryId,
      syncDirection,
    });
  }

  it("the push preview lists what the push sends: the linked profile's items at its column", async () => {
    const write = await connect(service, [{ id: "c1", goalTarget: 250 }]);
    await withLinkedProfile(async (ctx) => {
      const car = seedBudgetItem(ctx.db, ctx.linked, {
        subcategory: "Car",
        amounts: [100, 300],
      });
      const gym = seedBudgetItem(ctx.db, ctx.linked, {
        subcategory: "Gym",
        amounts: [50],
      });
      await linkItem(ctx, car, "c1", "push");
      await linkItem(ctx, gym, "c2", "push");

      const plan = await ctx.caller.budget.computeSyncPlan({
        direction: "push",
      });
      expect(plan.columnLabel).toBe("Full");
      expect(plan.entries).toEqual([
        { name: "Car", current: 250, amount: 300, skip: null },
        { name: "Gym", current: null, amount: null, skip: "missing" },
      ]);

      const result = await ctx.caller.budget.syncBudgetToApi();
      expect(write.mock.calls).toEqual([["c1", 300]]);
      expect(result.skipped.missing).toEqual(["Gym"]);
    });
  });

  it("the push preview's linked-contribution amount is the push's, from the settings' Contribution Profile", async () => {
    const write = await connect(service, []);
    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const contrib = db
        .insert(sqliteSchema.contributionAccounts)
        .values({
          personId: seed.personId,
          jobId: null,
          accountType: "ira",
          parentCategory: "Retirement",
          taxTreatment: "tax_free",
          employerMatchType: "none",
          isActive: true,
          ownership: "individual",
        })
        .returning({ id: sqliteSchema.contributionAccounts.id })
        .get();
      const itemId = seed.itemIds[0]!;
      await caller.budget.linkContributionAccount({
        budgetItemId: itemId,
        contributionAccountId: contrib.id,
      });
      await linkItem({ caller } as Caller, itemId, "c1", "push");
      // The item's own amounts are frozen at a pre-link value.
      db.update(sqliteSchema.budgetItems)
        .set({ amounts: [100] })
        .where(eq(sqliteSchema.budgetItems.id, itemId))
        .run();
      const profileId = seedContributionProfile(db, {
        name: "Settings' Contribution Profile",
        contributionActiveFields: {
          contributionAccounts: {
            [String(contrib.id)]: {
              contributionValue: "900",
              contributionMethod: "fixed_annual",
            },
          },
        },
      });
      // One statement per exec: the PostgreSQL bridge rewrites an upsert.
      sqlite.exec(
        `INSERT OR REPLACE INTO app_settings (key, value) VALUES ('${SK_ACTIVE_CONTRIB_PROFILE_ID}', '${profileId}')`,
      );
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('${service}', '{}', ${seed.profileId}, 0)`,
      );

      const plan = await caller.budget.computeSyncPlan({ direction: "push" });
      expect(plan.entries).toEqual([
        { name: "Rent", current: null, amount: 75, skip: null },
      ]);
      await caller.budget.syncBudgetToApi();
      expect(write.mock.calls).toEqual([["c1", 75]]);
    } finally {
      cleanup();
    }
  });

  it("the pull preview lists what the pull writes, and leaves out a category with no goal", async () => {
    await connect(service, [
      { id: "c1", goalTarget: 250 },
      { id: "c2", goalTarget: 80 },
      { id: "c3", goalTarget: null },
      { id: "c4", goalTarget: 40 },
    ]);
    await withLinkedProfile(async (ctx) => {
      const item = (subcategory: string, amounts: unknown[]) =>
        seedBudgetItem(ctx.db, ctx.linked, {
          subcategory,
          amounts: amounts as number[],
        });
      const car = item("Car", [100, 300]);
      const gym = item("Gym", [50]);
      const tram = item("Tram", [10, 20]);
      const bus = item("Bus", [5, "x"]);
      await linkItem(ctx, car, "c1", "pull");
      await linkItem(ctx, gym, "c2", "pull");
      await linkItem(ctx, tram, "c3", "pull");
      await linkItem(ctx, bus, "c4", "pull");

      const plan = await ctx.caller.budget.computeSyncPlan({
        direction: "pull",
      });
      expect(plan.columnLabel).toBe("Full");
      expect(plan.entries).toEqual([
        {
          name: "Car",
          goalTarget: 250,
          current: { amount: 300, reason: null },
        },
        { name: "Gym", goalTarget: 80, current: null },
        {
          name: "Bus",
          goalTarget: 40,
          current: { amount: null, reason: "unreadable" },
        },
      ]);

      const result = await ctx.caller.budget.syncBudgetFromApi();
      expect(result.updated).toBe(2);
      expect(result.skippedUnwritable).toEqual(["Gym"]);
      const amounts = (id: number) =>
        ctx.db
          .select({ amounts: sqliteSchema.budgetItems.amounts })
          .from(sqliteSchema.budgetItems)
          .where(eq(sqliteSchema.budgetItems.id, id))
          .get()!.amounts;
      expect(amounts(car)).toEqual([100, 250]);
      expect(amounts(tram)).toEqual([10, 20]);
      expect(amounts(bus)).toEqual([5, 40]);
    });
  });

  it("the pull preview stops as the pull does when no month is cached", async () => {
    await connect(service, null);
    await withLinkedProfile(async ({ caller }) => {
      const refusal = `Ledgr has no copy of this month from ${budgetApiServiceLabel(service)} yet. Run Sync first.`;
      await expect(caller.budget.syncBudgetFromApi()).rejects.toThrow(refusal);
      await expect(
        caller.budget.computeSyncPlan({ direction: "pull" }),
      ).rejects.toThrow(refusal);
    });
  });

  it("the budget page's link names the linked profile and column with no cached month", async () => {
    await connect(service, null);
    await withLinkedProfile(async ({ caller, linked }) => {
      const result = await caller.budget.listApiActuals();
      expect(result.month).toBeNull();
      expect(result.syncedProfile).toEqual({ id: linked, stale: false });
      expect(result.linkedColumnIndex).toBe(1);
    });
  });
});
