/** Sync config router for managing the active budget API selection, linked profile/column settings, and category skip/unskip rules. */

import { z } from "zod/v4";
import { zId, zInt4 } from "@/lib/utils/zod-fields";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
} from "../../trpc";
import * as schema from "@/lib/db/schema";
import { getActiveBudgetApi, getApiConnection } from "@/lib/budget-api";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import { BUDGET_API_SERVICE_VALUES } from "@/lib/config/budget-apps";
import { credentialsRefusal } from "@/lib/config/display-labels";
import { serviceEnum } from "./_shared";
import { upsertSetting } from "@/server/data/settings";

const YNAB_APP_URL = "https://app.youneedabudget.com/";

export const syncConfigRouter = createTRPCRouter({
  /** Get the current active_budget_api setting */
  getActiveBudgetApi: protectedProcedure.query(async ({ ctx }) => {
    return getActiveBudgetApi(ctx.db);
  }),

  /** URL for the nav's "open budget API" link: YNAB's hosted app; Actual only once an
   *  External URL is set (its `serverUrl` is often unreachable from a browser). */
  getActiveBudgetApiLink: protectedProcedure.query(async ({ ctx }) => {
    const active = await getActiveBudgetApi(ctx.db);
    if (active === "none") return { service: active, url: null } as const;
    if (active === "ynab")
      return { service: active, url: YNAB_APP_URL } as const;
    const saved = await readStoredCredentials(ctx.db, "actual");
    const url = saved.status === "ok" ? saved.config.externalUrl : undefined;
    return { service: active, url: url ?? null } as const;
  }),

  /** Set the active_budget_api setting */
  setActiveBudgetApi: adminProcedure
    .input(z.object({ value: z.enum(["none", ...BUDGET_API_SERVICE_VALUES]) }))
    .mutation(async ({ ctx, input }) => {
      if (input.value !== "none") {
        const saved = await readStoredCredentials(ctx.db, input.value);
        if (saved.status !== "ok") {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: credentialsRefusal(
              input.value,
              saved.status,
              ctx.scope.can,
            ),
          });
        }
      }

      await upsertSetting(ctx.db, "active_budget_api", input.value);

      return { ok: true };
    }),

  /** Set (or clear) which Ledgr budget profile syncs with the budget API. */
  setLinkedProfile: adminProcedure
    .input(
      z.object({
        service: serviceEnum,
        profileId: zId.nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(schema.apiConnections)
        .set({ linkedProfileId: input.profileId })
        .where(eq(schema.apiConnections.service, input.service));
      return { ok: true };
    }),

  /** Set which budget column (mode) syncs with the budget API. */
  setLinkedColumn: adminProcedure
    .input(z.object({ service: serviceEnum, columnIndex: zInt4.min(0) }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .update(schema.apiConnections)
        .set({ linkedColumnIndex: input.columnIndex })
        .where(eq(schema.apiConnections.service, input.service));
      return { ok: true };
    }),

  /** Skip an API category — hide from "not in Ledgr" list */
  skipCategory: adminProcedure
    .input(z.object({ service: serviceEnum, categoryId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const conn = await getApiConnection(ctx.db, input.service);
      if (!conn)
        throw new TRPCError({ code: "NOT_FOUND", message: "No connection" });
      const current = conn.skippedCategoryIds ?? [];
      if (current.includes(input.categoryId)) return { ok: true };
      await ctx.db
        .update(schema.apiConnections)
        .set({ skippedCategoryIds: [...current, input.categoryId] })
        .where(eq(schema.apiConnections.service, input.service));
      return { ok: true };
    }),

  /** Unskip an API category — restore to "not in Ledgr" list */
  unskipCategory: adminProcedure
    .input(z.object({ service: serviceEnum, categoryId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const conn = await getApiConnection(ctx.db, input.service);
      if (!conn)
        throw new TRPCError({ code: "NOT_FOUND", message: "No connection" });
      const current = conn.skippedCategoryIds ?? [];
      await ctx.db
        .update(schema.apiConnections)
        .set({
          skippedCategoryIds: current.filter((id) => id !== input.categoryId),
        })
        .where(eq(schema.apiConnections.service, input.service));
      return { ok: true };
    }),
});
