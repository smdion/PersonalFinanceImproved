import type { Db, DbOrTx } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import { setBudgetItemLink } from "@/server/data/category-links";
import { refreshCategoryCache, BudgetApiError } from "@/lib/budget-api";
import {
  requireActiveBudgetApi,
  requireBudgetClient,
} from "@/server/services/budget/budget-client";
import type {
  BudgetAPIClient,
  BudgetApiService,
  PreparedGoalWrite,
} from "@/lib/budget-api";
import type { ApiSyncDirection } from "@/lib/config/enum-values";
import { writeStamp } from "@/lib/utils/clock";
import { log } from "@/lib/logger";
import {
  WriteStopped,
  namingLinkedItem,
  nothingChanged,
} from "@/lib/budget-api/errors";
import type { PullPlanEntry, PushPlanEntry } from "@/lib/pure/budget/sync-plan";
import {
  budgetPullPlan,
  budgetPushPlan,
  readSyncMonth,
} from "./budget-sync-plan";
import type { PushSkipReason } from "@/lib/config/push-skip-labels";

/** A linked item as a write records its sync. */
type LinkedRow = {
  id: number;
  subcategory: string;
  apiCategoryName: string | null;
  apiSyncDirection: ApiSyncDirection;
};

export async function syncBudgetFromApi(ctx: { db: Db; scope: RequestScope }) {
  const active = await requireActiveBudgetApi(ctx);
  const month = await readSyncMonth(ctx, active, "pull");

  return ctx.db.transaction(async (tx) => {
    const plan = await budgetPullPlan(ctx, active, { tx, month });
    const pulled = await writePull(tx, active, plan.entries);
    return { ...pulled, staleLink: plan.staleLink };
  });
}

/** Writes each entry of the pull's plan, inside the caller's transaction. */
async function writePull(
  tx: DbOrTx,
  active: BudgetApiService,
  entries: readonly PullPlanEntry<LinkedRow>[],
) {
  let updated = 0;
  const skippedUnwritable: string[] = []; // no stored linked column: named
  for (const { item, categoryId, amounts } of entries) {
    if (amounts === null) {
      skippedUnwritable.push(item.subcategory);
      continue;
    }
    await tx
      .update(schema.budgetItems)
      .set({ amounts })
      .where(eq(schema.budgetItems.id, item.id));
    await setBudgetItemLink(tx, {
      budgetItemId: item.id,
      service: active,
      categoryId,
      categoryName: item.apiCategoryName,
      syncDirection: item.apiSyncDirection,
      lastSyncedAt: writeStamp(),
    });
    updated++;
  }

  return { updated, skippedUnwritable };
}

/** The push's reads, every one before the first write (a read that fails
 *  stops the push with nothing written), for each entry with an amount.
 *  A refusal is worded for the reader (`canTake`). */
async function prepareGoalWrites<T extends { subcategory: string }>(
  client: Pick<BudgetAPIClient, "prepareGoalWrite">,
  entries: readonly PushPlanEntry<T>[],
  canTake: RequestScope["can"],
) {
  // Items the provider can't write ("unsupported") or whose target has
  // another shape ("conflict", see BudgetAPIClient.prepareGoalWrite):
  // counted per item, so "nothing to push" stays distinguishable.
  let skippedUnsupported = 0;
  // Items with no amount to push, named per reason (budgetPushAmount).
  const skippedAs: Record<PushSkipReason, string[]> = {
    unreadable: [],
    missing: [],
    unreadable_in_profile: [],
    no_pay_period: [],
  };
  const prepared: {
    entry: PushPlanEntry<T>;
    write: PreparedGoalWrite;
  }[] = [];
  for (const entry of entries) {
    if (entry.amount === null) {
      skippedAs[entry.skip].push(entry.item.subcategory);
      continue;
    }

    // Push as a goal target (plan-level, not month-specific)
    try {
      prepared.push({
        entry,
        write: await client.prepareGoalWrite(
          entry.categoryId,
          "monthly",
          entry.amount,
        ),
      });
    } catch (err) {
      if (
        err instanceof BudgetApiError &&
        (err.code === "unsupported" || err.code === "conflict")
      ) {
        skippedUnsupported++;
        continue;
      }
      const item = {
        name: entry.item.subcategory,
        kind: "budget item",
      } as const;
      throw nothingChanged(namingLinkedItem(err, item, canTake));
    }
  }
  return { prepared, skippedUnsupported, skippedAs };
}

export async function syncBudgetToApi(ctx: { db: Db; scope: RequestScope }) {
  const { service: active, client } = await requireBudgetClient(ctx);
  const plan = await budgetPushPlan(ctx, active);

  const { prepared, skippedUnsupported, skippedAs } = await prepareGoalWrites(
    client,
    plan.entries,
    ctx.scope.can,
  );

  let pushed = 0;
  let writeError: unknown;
  try {
    for (const { entry, write } of prepared) {
      await write.apply();
      pushed++;
      await setBudgetItemLink(ctx.db, {
        budgetItemId: entry.item.id,
        service: active,
        categoryId: entry.categoryId,
        categoryName: entry.item.apiCategoryName,
        syncDirection: entry.item.apiSyncDirection,
        lastSyncedAt: writeStamp(),
      });
    }
  } catch (err) {
    writeError = err;
  }

  // Push writes to the budget app, not budget_api_cache: refresh it so
  // previews show what was just pushed, not pre-push diffs.
  if (pushed > 0) {
    try {
      await refreshCategoryCache(ctx, active, client);
    } catch (err) {
      // Pushes already succeeded remotely — a stale cache must not turn
      // a successful push into a client-visible failure.
      log("error", "post_push_cache_refresh_failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (writeError !== undefined)
    // Some targets may already be written: say how many.
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: `Pushed ${pushed} of ${prepared.length} budget targets, then failed: ${writeError instanceof Error ? writeError.message : String(writeError)}`,
      cause: new WriteStopped(
        `Pushed ${pushed} of ${prepared.length} budget targets`,
        `Pushed ${pushed} of ${prepared.length} budget targets before it stopped.`,
        writeError,
      ),
    });

  // `skipped`: the items with no amount to push, named per PushSkipReason.
  return {
    pushed,
    skippedUnsupported,
    skipped: skippedAs,
    service: active,
    staleLink: plan.staleLink,
  };
}
