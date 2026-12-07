/**
 * The budget app's sync target: the linked profile and column, read once for
 * the pull, the push and the budget page's link. A link naming no profile
 * reads as none chosen (the active profile) and says so; it never throws.
 * Both budget apps.
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeEach } from "vitest";
import {
  createTestCallerFor,
  seedStandardDataset,
  adminSession,
} from "./setup";
import { goalClient } from "../helpers/goal-client";
import { budgetRouter } from "@/server/routers/budget";
import { syncRouter } from "@/server/routers/sync";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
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
  };
});

// Runs once when a budget profile's row lock is taken: a write that commits
// while the caller waits for the lock.
const onProfileLock = vi.hoisted(() => ({
  run: null as null | (() => void),
}));
vi.mock("@/server/data/lock-row", async (orig) => {
  const real = await orig<typeof import("@/server/data/lock-row")>();
  const schema = await import("@/lib/db/schema");
  return {
    ...real,
    lockedRow: (...args: Parameters<typeof real.lockedRow>) => {
      if (args[1] === schema.budgetProfiles && onProfileLock.run) {
        const run = onProfileLock.run;
        onProfileLock.run = null;
        run();
      }
      return real.lockedRow(...args);
    },
  };
});

const STALE_PROFILE_ID = 9999;

beforeEach(async () => {
  onProfileLock.run = null;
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

  it("the pull reads its target under the profile's row lock, so a column removed meanwhile is not written back", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(service);
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { categories: [{ id: "c1", goalTarget: 1500 }] },
    });
    const { caller, db, sqlite, cleanup } =
      await createTestCaller(adminSession);
    try {
      const seed = seedStandardDataset(db);
      const itemId = seed.itemIds[0]!;
      sqlite.exec(
        `INSERT INTO api_connections (service, config, linked_profile_id, linked_column_index) VALUES ('${service}', '{}', ${seed.profileId}, 1);
         UPDATE budget_profiles SET column_labels = '["Lean","Full"]' WHERE id = ${seed.profileId};
         UPDATE budget_items SET amounts = '[100,200]' WHERE id = ${itemId}`,
      );
      await caller.budget.linkToApi({
        budgetItemId: itemId,
        service,
        apiCategoryId: "c1",
        apiCategoryName: "Linked",
        syncDirection: "pull",
      });
      // Column "Lean" is removed while the pull waits for the lock.
      onProfileLock.run = () =>
        sqlite.exec(
          `UPDATE budget_profiles SET column_labels = '["Full"]' WHERE id = ${seed.profileId};
           UPDATE budget_items SET amounts = '[200]' WHERE id = ${itemId};
           UPDATE api_connections SET linked_column_index = 0 WHERE service = '${service}'`,
        );
      const result = await caller.budget.syncBudgetFromApi();
      expect(onProfileLock.run).toBeNull();
      expect(result.updated).toBe(1);
      const row = sqlite
        .prepare("SELECT amounts FROM budget_items WHERE id = ?")
        .get(itemId) as { amounts: string };
      expect(JSON.parse(row.amounts)).toEqual([1500]);
    } finally {
      cleanup();
    }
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

  it("the budget page's link reads no profile for a deleted one, a column inside the active profile's, and marks the active profile as synced, stale", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(service);
    (cacheGet as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { categories: [] },
    });
    await withStaleLink(5, async ({ caller, seed }) => {
      const result = await caller.budget.listApiActuals();
      expect(result.linkedProfileId).toBeNull();
      expect(result.linkedColumnIndex).toBe(1);
      expect(result.staleLink).toBe(true);
      expect(result.syncedProfile).toEqual({ id: seed.profileId, stale: true });
    });
  });

  it("the integrations preview says a link names a deleted profile, and reads the active profile", async () => {
    const { getActiveBudgetApi, cacheGet } = await import("@/lib/budget-api");
    (getActiveBudgetApi as ReturnType<typeof vi.fn>).mockResolvedValue(service);
    (cacheGet as ReturnType<typeof vi.fn>).mockImplementation((async (
      _db: unknown,
      _service: unknown,
      key: string,
    ) =>
      key === "accounts"
        ? { data: [], fetchedAt: new Date() }
        : null) as never);
    await withStaleLink(0, async ({ caller }) => {
      const preview = await caller.sync.getPreview({ service });
      if (!preview.synced) throw new Error("expected synced:true");
      expect(preview.profile.staleLink).toBe(true);
      expect(preview.profile.linkedProfileId).toBeNull();
      expect(preview.profile.linkedProfileName).toBe("Main Budget");
    });
  });
});
