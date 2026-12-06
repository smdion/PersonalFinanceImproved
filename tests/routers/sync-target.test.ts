/**
 * The budget app's sync target: the linked profile and column, read once for
 * the pull, the push and the budget page's link. A link naming no profile
 * reads as none chosen (the active profile) and says so; it never throws.
 * Both budget apps.
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { createTestCaller, seedStandardDataset, adminSession } from "./setup";
import { goalClient } from "../helpers/goal-client";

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

const STALE_PROFILE_ID = 9999;

beforeEach(async () => {
  const mod = await import("@/lib/budget-api");
  for (const fn of [
    mod.getActiveBudgetApi,
    mod.cacheGet,
    mod.getClientForService,
  ])
    (fn as ReturnType<typeof vi.fn>).mockReset();
  (mod.getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(
    "none",
  );
  (mod.cacheGet as ReturnType<typeof vi.fn>).mockResolvedValue(null);
  (mod.getClientForService as ReturnType<typeof vi.fn>).mockResolvedValue(null);
});

describe.each(["ynab", "actual"] as const)("sync target (%s)", (service) => {
  async function withStaleLink<T>(
    linkedColumnIndex: number,
    run: (ctx: {
      caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
      seed: ReturnType<typeof seedStandardDataset>;
    }) => Promise<T>,
  ): Promise<T> {
    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('${service}', '{}', ${STALE_PROFILE_ID}, ${linkedColumnIndex});
         UPDATE budget_profiles SET column_labels = '["Lean","Full"]' WHERE id = ${seed.profileId};
         UPDATE budget_items SET amounts = '[100,200]' WHERE id = ${seed.itemIds[0]}`,
      );
      return await run({ caller, seed });
    } finally {
      cleanup();
    }
  }

  it("the pull writes the active profile when the link names a deleted one", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(service);
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { categories: [{ id: "c1", goalTarget: 1500 }] },
    });
    await withStaleLink(1, async ({ caller, seed }) => {
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service,
        apiCategoryId: "c1",
        apiCategoryName: "Linked",
        syncDirection: "pull",
      });
      const result = await caller.budget.syncBudgetFromApi();
      expect(result.updated).toBe(1);
      expect(result.staleLink).toBe(true);
    });
  });

  it("the push sends the active profile when the link names a deleted one", async () => {
    const { getActiveBudgetApi, getClientForService } =
      await import("@/lib/budget-api");
    const updateGoal = vi.fn().mockResolvedValue(undefined);
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(service);
    (getClientForService as ReturnType<typeof vi.fn>).mockResolvedValue(
      goalClient(updateGoal),
    );
    await withStaleLink(0, async ({ caller, seed }) => {
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[0]!,
        service,
        apiCategoryId: "c1",
        apiCategoryName: "Linked",
        syncDirection: "push",
      });
      const result = await caller.budget.syncBudgetToApi();
      expect(result.pushed).toBe(1);
      expect(result.staleLink).toBe(true);
    });
  });

  it("the budget page's link reads no profile for a deleted one, and a column inside the active profile's", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(service);
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { categories: [] },
    });
    await withStaleLink(5, async ({ caller }) => {
      const result = await caller.budget.listApiActuals();
      expect(result.linkedProfileId).toBeNull();
      expect(result.linkedColumnIndex).toBe(1);
      expect(result.staleLink).toBe(true);
    });
  });
});
