/**
 * Tiingo router: the market-data API key (benchmark price history). Saving,
 * testing and removing the key are admin-only, as the Integrations page is;
 * getStatus is protected and never returns the key.
 */

import { z } from "zod/v4";
import { TRPCError } from "@trpc/server";
import { adminProcedure, createTRPCRouter, protectedProcedure } from "../trpc";
import {
  saveTiingoConnection,
  removeTiingoConnection,
} from "@/lib/tiingo/connection";
import {
  credentialsStatus,
  readStoredCredentials,
} from "@/lib/db/stored-credentials";
import { unreadableCredentialsNote } from "@/lib/config/display-labels";
import { testApiKey } from "@/lib/tiingo/client";
import { refreshMarketCloses } from "@/server/services/investments/market-close-refresh";
import type { ProbeResult } from "@/lib/http/probe-result";
import {
  BudgetApiError,
  externalErrorSentence,
  nothingChanged,
  userMessageFor,
} from "@/lib/budget-api/errors";

/** Only an auth failure means the key is bad — rate limits, timeouts and 5xx say nothing about the key. */
function describeTiingoError(e: unknown): string {
  const msg = (e instanceof Error ? e.message : "Unknown error").slice(0, 200);
  if (e instanceof BudgetApiError && e.code === "auth") {
    return `Tiingo rejected the API key: ${msg}`;
  }
  if (e instanceof BudgetApiError && e.code === "bad-response")
    return externalErrorSentence(e);
  return `Couldn't reach Tiingo to verify the key: ${msg}`;
}

export const tiingoRouter = createTRPCRouter({
  /** Validate a key against Tiingo, then store it encrypted. An invalid key is never saved. */
  saveKey: adminProcedure
    .input(z.object({ apiKey: z.string().trim().min(1) }))
    .mutation(async ({ ctx, input }) => {
      try {
        await testApiKey(input.apiKey);
      } catch (e) {
        // Nothing is stored until Tiingo accepts the key.
        const cause = e instanceof BudgetApiError ? nothingChanged(e) : e;
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: userMessageFor(cause) ?? describeTiingoError(e),
          cause,
        });
      }
      await saveTiingoConnection(ctx.db, input.apiKey);
      // Prices the held funds now, not at the next refresh; never throws.
      void refreshMarketCloses(ctx.db, ctx.scope.asOf);
      return { ok: true as const };
    }),

  /** Test the stored key and report how far back price history goes. */
  testConnection: adminProcedure.mutation(
    async ({
      ctx,
    }): Promise<
      ProbeResult<{ ticker: string; historyStart: string | null }>
    > => {
      const saved = await readStoredCredentials(ctx.db, "tiingo");
      if (saved.status !== "ok")
        return {
          ok: false as const,
          error:
            saved.status === "none"
              ? "No Tiingo connection configured"
              : unreadableCredentialsNote("Tiingo key", ctx.scope.can),
        };
      const { apiKey } = saved.config;
      try {
        const meta = await testApiKey(apiKey);
        return {
          ok: true as const,
          ticker: meta.ticker,
          historyStart: meta.startDate,
        };
      } catch (e) {
        return { ok: false as const, error: describeTiingoError(e) };
      }
    },
  ),

  /** Remove the stored key. */
  removeConnection: adminProcedure.mutation(async ({ ctx }) => {
    await removeTiingoConnection(ctx.db);
    return { ok: true as const };
  }),

  /** Connection status for the Settings integrations card. Never returns the key. */
  getStatus: protectedProcedure.query(async ({ ctx }) =>
    credentialsStatus(await readStoredCredentials(ctx.db, "tiingo")),
  ),
});
