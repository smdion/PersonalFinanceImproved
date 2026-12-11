/**
 * The budget-app refusals each sync path raises, worded for its reader. An
 * admin reads the step; a viewer holding one permission (the path's own, or
 * Budget for the sync plan any reader can ask for) reads that an admin can
 * take a step in Settings → Integrations, which is admin only. An orphaned
 * link's step is on the push's own page, so both read it. Both budget apps.
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeEach } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  createViewerSessionWithPermissions,
  seedSavingsGoal,
  seedSavingsGoalAllocation,
  seedStandardDataset,
} from "./setup";
import {
  getActiveBudgetApi,
  getClientForService,
  type BudgetAPIClient,
} from "@/lib/budget-api";
import { serviceError, userMessageFor } from "@/lib/budget-api/errors";
import type { Permission } from "@/lib/config/permissions";
import { goalClient } from "../helpers/goal-client";
import { budgetRouter } from "@/server/routers/budget";
import { savingsRouter } from "@/server/routers/savings";
import { syncRouter } from "@/server/routers/sync";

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

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  savings: savingsRouter,
  sync: syncRouter,
});
type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

type Reader = "admin" | "holder";
const READERS: Reader[] = ["admin", "holder"];

/** Each refusal's text for an admin and for a permission holder. */
const noApp = {
  admin:
    "No budget app is chosen for sync. Choose one in Settings → Integrations.",
  holder:
    "No budget app is chosen for sync. An admin can choose one in Settings → Integrations.",
};
const noConnection = (label: string) => ({
  admin: `No ${label} connection is set up. Save its credentials in Settings → Integrations first.`,
  holder: `No ${label} connection is set up. An admin can save its credentials in Settings → Integrations.`,
});
/** The page whose gate the holder passes links it again, so both read the step. */
const gone = (name: string, step: string) => {
  const text = `"${name}" is linked to a category that no longer exists in Actual. ${step} Nothing was changed.`;
  return { admin: text, holder: text };
};

/** The refusal `call` raises, read by an admin or by a viewer holding only `permission`. */
async function refusal(
  reader: Reader,
  permission: Permission,
  call: (ctx: Ctx) => Promise<unknown>,
): Promise<{ message: string; userMessage: string | null }> {
  const ctx = await createTestCaller(
    reader === "admin"
      ? adminSession
      : createViewerSessionWithPermissions([permission]),
  );
  try {
    const err = await call(ctx).then(
      () => new Error("not refused"),
      (e: unknown) => e,
    );
    return {
      message: err instanceof Error ? err.message : String(err),
      userMessage: userMessageFor(err),
    };
  } finally {
    ctx.cleanup();
  }
}

/** An Actual client whose goal reads find every linked category gone. */
function orphanedClient() {
  return goalClient(
    vi.fn(),
    serviceError(
      "Actual",
      "An item is linked to a category that no longer exists in Actual.",
      "orphaned-link",
    ),
    // eslint-disable-next-line no-restricted-syntax -- a goal-only client: these pushes call only prepareGoalWrite
  ) as unknown as BudgetAPIClient;
}

beforeEach(() => {
  vi.mocked(getActiveBudgetApi).mockReset().mockResolvedValue("none");
  vi.mocked(getClientForService).mockReset().mockResolvedValue(null);
});

describe.each(READERS)("budget-app refusals for %s", (reader) => {
  it("budget.computeSyncPlan with no budget app", async () => {
    const r = await refusal(reader, "budget", async ({ caller, db }) => {
      seedStandardDataset(db);
      return caller.budget.computeSyncPlan({ direction: "pull" });
    });
    expect(r.message).toBe(noApp[reader]);
  });

  it("budget.syncBudgetFromApi with no budget app", async () => {
    const r = await refusal(reader, "budget", async ({ caller, db }) => {
      seedStandardDataset(db);
      return caller.budget.syncBudgetFromApi();
    });
    expect(r.message).toBe(noApp[reader]);
  });

  it("budget.syncBudgetToApi with no YNAB connection", async () => {
    vi.mocked(getActiveBudgetApi).mockResolvedValue("ynab");
    const r = await refusal(reader, "budget", async ({ caller, db }) => {
      seedStandardDataset(db);
      return caller.budget.syncBudgetToApi();
    });
    expect(r.message).toBe(noConnection("YNAB")[reader]);
  });

  it("budget.syncBudgetToApi with an item linked to a category Actual no longer has", async () => {
    vi.mocked(getActiveBudgetApi).mockResolvedValue("actual");
    vi.mocked(getClientForService).mockResolvedValue(orphanedClient());
    const r = await refusal(reader, "budget", async ({ caller, db }) => {
      const seed = seedStandardDataset(db);
      await caller.budget.linkToApi({
        budgetItemId: seed.itemIds[1]!,
        service: "actual",
        apiCategoryId: "api-cat-gone",
        apiCategoryName: "Cat Gone",
        syncDirection: "push",
      });
      return caller.budget.syncBudgetToApi();
    });
    expect(r.userMessage).toBe(
      gone("Groceries", "Link it again on the Budget page.")[reader],
    );
  });

  it("savings.pushContributionsToApi with no Actual connection", async () => {
    vi.mocked(getActiveBudgetApi).mockResolvedValue("actual");
    const r = await refusal(reader, "savings", async ({ caller, db }) => {
      seedStandardDataset(db);
      return caller.savings.pushContributionsToApi();
    });
    expect(r.message).toBe(noConnection("Actual Budget")[reader]);
  });

  it("savings.pushContributionsToApi with a goal linked to a category Actual no longer has", async () => {
    vi.mocked(getActiveBudgetApi).mockResolvedValue("actual");
    vi.mocked(getClientForService).mockResolvedValue(orphanedClient());
    const r = await refusal(reader, "savings", async ({ caller, db }) => {
      const { profileId } = seedStandardDataset(db);
      const goalId = seedSavingsGoal(db, { name: "Roof Fund" });
      seedSavingsGoalAllocation(db, goalId, profileId, {
        monthlyContribution: "100",
      });
      await caller.savings.linkGoalToApi({
        goalId,
        service: "actual",
        apiCategoryId: "cat-gone",
        apiCategoryName: "Roof",
      });
      return caller.savings.pushContributionsToApi();
    });
    expect(r.userMessage).toBe(
      gone("Roof Fund", "Unlink it on the Savings page. Then link it again.")[
        reader
      ],
    );
  });

  it.each([
    ["ynab", "YNAB"],
    ["actual", "Actual Budget"],
  ] as const)("sync.syncAll with no %s connection", async (service, label) => {
    const r = await refusal(reader, "sync", ({ caller }) =>
      caller.sync.syncAll({ service }),
    );
    expect(r.message).toBe(noConnection(label)[reader]);
  });

  it("budget.syncBudgetFromApi before any sync has cached the month", async () => {
    vi.mocked(getActiveBudgetApi).mockResolvedValue("ynab");
    const r = await refusal(reader, "budget", async ({ caller, db }) => {
      seedStandardDataset(db);
      return caller.budget.syncBudgetFromApi();
    });
    expect(r.message).toBe(
      `Ledgr has no copy of this month from YNAB yet. ${
        reader === "admin"
          ? "Run Sync first."
          : "Someone with the Sync permission can run Sync."
      }`,
    );
  });

  it("sync.resyncPortfolioPush with no budget app", async () => {
    const r = await refusal(reader, "sync", ({ caller }) =>
      caller.sync.resyncPortfolioPush({ snapshotId: 1 }),
    );
    expect(r.message).toBe(noApp[reader]);
  });
});
