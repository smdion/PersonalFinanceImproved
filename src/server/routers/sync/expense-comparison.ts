import { z } from "zod/v4";
import { protectedProcedure } from "../../trpc";
import { log } from "@/lib/logger";
import {
  getClientForService,
  getActiveBudgetApi,
  cacheGet,
} from "@/lib/budget-api";
import {
  categorySpend,
  type SpendCategoryGroup,
} from "@/lib/pure/budget/category-spend";
import { zCalendarDate } from "@/lib/utils/zod-fields";

/** The cached category list as the comparison reads it. A list cached
 *  before groups carried `isIncome` has none: not income until the next
 *  sync, which also brings Actual's names. */
const cachedCategoryGroups = z.array(
  z.looseObject({
    name: z.string().optional(),
    isIncome: z.boolean().optional(),
    categories: z.array(
      z.looseObject({ id: z.string(), name: z.string().optional() }),
    ),
  }),
);

/** The cached category groups; none when unread or unreadable. */
async function cachedGroups(
  db: Parameters<typeof cacheGet>[0],
  service: Parameters<typeof cacheGet>[1],
): Promise<SpendCategoryGroup[]> {
  const cached = await cacheGet(db, service, "categories");
  if (!cached) return [];
  const groups = cachedCategoryGroups.safeParse(cached.data);
  if (!groups.success) {
    log("warn", "expense_comparison.categories_cache_unreadable", {
      service,
      error: groups.error.message.slice(0, 200),
    });
    return [];
  }
  return groups.data;
}

export const expenseComparisonProcedures = {
  /** Compare expenses between two periods using cached transaction data. */
  computeExpenseComparison: protectedProcedure
    .input(
      z.object({
        currentStart: zCalendarDate,
        currentEnd: zCalendarDate,
        priorStart: zCalendarDate,
        priorEnd: zCalendarDate,
      }),
    )
    .query(async ({ ctx, input }) => {
      const active = await getActiveBudgetApi(ctx.db);
      if (active === "none")
        return { categories: [], total: null, service: null };

      const txCache = await cacheGet(ctx.db, active, "transactions");
      if (!txCache) return { categories: [], total: null, service: active };

      const client = await getClientForService(ctx.db, active);
      const comparison = categorySpend(
        txCache.data,
        {
          current: { start: input.currentStart, end: input.currentEnd },
          prior: { start: input.priorStart, end: input.priorEnd },
        },
        await cachedGroups(ctx.db, active),
        client?.getExcludedCategoryNames() ?? new Set(),
      );
      return { ...comparison, service: active };
    }),
};
