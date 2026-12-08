import { z } from "zod/v4";
import { budgetProcedure, protectedProcedure } from "../../trpc";
import {
  syncBudgetFromApi,
  syncBudgetToApi,
} from "@/server/services/sync/budget-amounts-sync";
import {
  budgetSyncPlan,
  syncPlanView,
} from "@/server/services/sync/budget-sync-plan";
import { requireActiveBudgetApi } from "@/server/services/budget/budget-client";

export const apiSyncProcedures = {
  /** What a push or pull would write (the plan the write carries out), for
   *  the budget page's preview. */
  computeSyncPlan: protectedProcedure
    .input(z.object({ direction: z.enum(["push", "pull"]) }))
    .query(async ({ ctx, input }) =>
      syncPlanView(
        await budgetSyncPlan(
          ctx,
          await requireActiveBudgetApi(ctx.db),
          input.direction,
        ),
      ),
    ),

  /** Pull budgeted amounts from API for all linked items (API -> Ledgr). */
  syncBudgetFromApi: budgetProcedure
    .input(z.object({}).optional())
    .mutation(({ ctx }) => syncBudgetFromApi(ctx)),

  /** Push budget amounts to API for all linked items (Ledgr -> API). */
  syncBudgetToApi: budgetProcedure
    .input(z.object({}).optional())
    .mutation(({ ctx }) => syncBudgetToApi(ctx)),
};
