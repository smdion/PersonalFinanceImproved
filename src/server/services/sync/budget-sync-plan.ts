import type { Db, DbOrTx } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { lockedRow } from "@/server/data/lock-row";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import { loadBudgetItemLinks } from "@/server/data/category-links";
import { cacheGet, type BudgetApiService } from "@/lib/budget-api";
import { currentMonthKey } from "@/lib/utils/date-keys";
import { noSyncedMonthRefusal } from "@/lib/config/display-labels";
import { resolveLinkedBudgetItemAmounts } from "@/server/services/budget/linked-items";
import { resolveProfileSelection } from "@/server/services/profile-selection";
import { getSyncBudgetTarget } from "@/server/data/sync-target";
import {
  planBudgetPull,
  planBudgetPush,
  type MonthGoalTargets,
} from "@/lib/pure/budget/sync-plan";

type Ctx = { db: Db; scope: RequestScope };
type Direction = "push" | "pull";

/** The goal targets of the budget app's cached month. A pull needs them:
 *  with no cached month it stops, before anything is read or written. */
export async function readSyncMonth(
  { db, scope }: Ctx,
  service: BudgetApiService,
  direction: Direction,
): Promise<MonthGoalTargets> {
  const key = `months/${currentMonthKey(scope.asOf)}` as const;
  const month = await cacheGet(db, service, key);
  if (!month && direction === "pull")
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: noSyncedMonthRefusal(service, scope.can),
    });
  return new Map(
    (month?.data.categories ?? []).map((c) => [c.id, c.goalTarget ?? null]),
  );
}

/** The profile and column a sync reads, never a client's. Under a pull's
 *  transaction it is read again under the profile's row lock (the one column
 *  edits take), so a column removed while the pull waits is never written. */
async function readTarget(
  db: DbOrTx,
  service: BudgetApiService,
  lock: boolean,
) {
  const target = await getSyncBudgetTarget(db, service);
  if (!target.profile)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "No linked or active budget profile",
    });
  if (!lock) return { ...target, profile: target.profile };
  await lockedRow(db, schema.budgetProfiles, target.profile.id);
  const underLock = await getSyncBudgetTarget(db, service);
  const { profile } = underLock;
  if (profile?.id !== target.profile.id)
    throw new TRPCError({
      code: "CONFLICT",
      message: "The budget profile this sync writes changed. Try again.",
    });
  return { ...underLock, profile };
}

async function linkedItems(
  db: DbOrTx,
  profileId: number,
  service: BudgetApiService,
) {
  const rows = await db
    .select()
    .from(schema.budgetItems)
    .where(eq(schema.budgetItems.profileId, profileId));
  const links = await loadBudgetItemLinks(
    db,
    rows.map((i) => i.id),
    service,
  );
  return rows.map((i) => {
    const link = links.get(i.id);
    return {
      ...i,
      apiCategoryId: link?.categoryId ?? null,
      apiCategoryName: link?.categoryName ?? null,
      apiSyncDirection: link?.syncDirection ?? "pull",
    };
  });
}

/** What a plan reads: the month, the target and its linked items. */
async function planInput(
  ctx: Ctx,
  service: BudgetApiService,
  direction: Direction,
  inTransaction?: { tx: DbOrTx; month: MonthGoalTargets },
) {
  const month =
    inTransaction?.month ?? (await readSyncMonth(ctx, service, direction));
  const db = inTransaction?.tx ?? ctx.db;
  const target = await readTarget(db, service, inTransaction !== undefined);
  const { profile, column, staleLink } = target;
  const items = await linkedItems(db, profile.id, service);
  const columns = profile.columnLabels.length;
  return { at: { profile, column, staleLink, service }, month, items, columns };
}

/** What a pull writes. Its writer passes its transaction and the month it
 *  read first; the preview reads the same plan without them. */
export async function budgetPullPlan(
  ctx: Ctx,
  service: BudgetApiService,
  inTransaction?: { tx: DbOrTx; month: MonthGoalTargets },
) {
  const input = await planInput(ctx, service, "pull", inTransaction);
  const { at, month, items, columns } = input;
  const entries = planBudgetPull(items, month, at.column, columns);
  return { ...at, direction: "pull" as const, entries };
}

/** What a push sends. A contribution-linked item's amount is the
 *  Contribution Profile's that the settings name, resolved now (its stored
 *  `amounts` are frozen), never a page's selection. */
export async function budgetPushPlan(ctx: Ctx, service: BudgetApiService) {
  const { at, month, items, columns } = await planInput(ctx, service, "push");
  const resolved = await resolveLinkedBudgetItemAmounts(
    ctx,
    items,
    columns,
    await resolveProfileSelection(ctx.scope),
  );
  const entries = planBudgetPush(resolved, month, at.column, columns);
  return { ...at, direction: "push" as const, entries };
}

/** The plan a push or a pull carries out, as its preview reads it. */
export function budgetSyncPlan(
  ctx: Ctx,
  service: BudgetApiService,
  direction: Direction,
) {
  return direction === "pull"
    ? budgetPullPlan(ctx, service)
    : budgetPushPlan(ctx, service);
}

/** The plan as the budget page's preview reads it: names and amounts. */
export function syncPlanView(plan: Awaited<ReturnType<typeof budgetSyncPlan>>) {
  const at = {
    service: plan.service,
    columnLabel: plan.profile.columnLabels[plan.column] ?? null,
  };
  if (plan.direction === "pull")
    return {
      ...at,
      direction: plan.direction,
      entries: plan.entries.map((e) => ({
        name: e.item.subcategory,
        goalTarget: e.goalTarget,
        current: e.current,
      })),
    };
  return {
    ...at,
    direction: plan.direction,
    entries: plan.entries.map((e) => ({
      name: e.item.subcategory,
      current: e.current,
      ...(e.amount === null
        ? { amount: null, skip: e.skip }
        : { amount: e.amount, skip: null }),
    })),
  };
}
