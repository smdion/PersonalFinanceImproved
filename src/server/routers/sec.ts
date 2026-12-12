/**
 * SEC router: the fair-access contact and the weekly fund-facts refresh. The
 * contact's setup is admin-only, like the Integrations page; refreshNow stays
 * on `sync`. getStatus never returns the contact.
 */
import { z } from "zod/v4";
import { TRPCError } from "@trpc/server";
import { isNotNull } from "drizzle-orm";
import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
  syncProcedure,
} from "../trpc";
import * as schema from "@/lib/db/schema";
import { removeSecConnection, saveSecConnection } from "@/lib/sec/connection";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import { unreadableCredentialsNote } from "@/lib/config/display-labels";
import { SecRateLimitError, testSecContact } from "@/lib/sec/client";
import type { ProbeResult } from "@/lib/http/probe-result";
import {
  BudgetApiError,
  nothingChanged,
  userMessageFor,
} from "@/lib/budget-api/errors";
import {
  getSecFactsStatus,
  syncSecurityFacts,
} from "@/server/services/investments/sec-facts";

const MANUAL_REFRESH_GAP_MS = 10 * 60 * 1000;
let lastManualRefresh = 0;

function describe(e: unknown): string {
  if (e instanceof SecRateLimitError)
    return "SEC declined the request — check the contact email, or try again later.";
  return (
    userMessageFor(e) ??
    `Couldn't reach SEC: ${(e instanceof Error ? e.message : "Unknown error").slice(0, 200)}`
  );
}

export const secRouter = createTRPCRouter({
  /** Check SEC accepts the contact, then store it encrypted. */
  saveContact: adminProcedure
    .input(z.object({ contactEmail: z.email().max(200) }))
    .mutation(async ({ ctx, input }) => {
      try {
        await testSecContact(input.contactEmail);
      } catch (e) {
        // Nothing is stored until SEC accepts the contact.
        const cause = e instanceof BudgetApiError ? nothingChanged(e) : e;
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: describe(cause),
          cause,
        });
      }
      await saveSecConnection(ctx.db, input.contactEmail);
      return { ok: true as const };
    }),

  /** Test the stored contact. */
  testConnection: adminProcedure.mutation(
    async ({ ctx }): Promise<ProbeResult<{ funds: number }>> => {
      try {
        const saved = await readStoredCredentials(ctx.db, "sec");
        if (saved.status !== "ok")
          return {
            ok: false as const,
            error:
              saved.status === "none"
                ? "SEC isn't set up"
                : unreadableCredentialsNote("SEC contact", ctx.scope.can),
          };
        const funds = await testSecContact(saved.config.contactEmail);
        return { ok: true as const, funds };
      } catch (e) {
        return { ok: false as const, error: describe(e) };
      }
    },
  ),

  /** Check every held fund for new filings now (at most every 10 minutes). */
  refreshNow: syncProcedure.mutation(async ({ ctx }) => {
    if (Date.now() - lastManualRefresh < MANUAL_REFRESH_GAP_MS)
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message:
          "Fund facts were refreshed moments ago — try again in a few minutes.",
      });
    lastManualRefresh = Date.now();
    return syncSecurityFacts(ctx.db, { force: true, now: ctx.scope.asOf });
  }),

  /** Forget the stored SEC contact; fund facts already fetched stay. */
  removeConnection: adminProcedure.mutation(async ({ ctx }) => {
    await removeSecConnection(ctx.db);
    return { ok: true as const };
  }),

  /** Status for Settings and Data sources. Never returns the contact. */
  getStatus: protectedProcedure.query(async ({ ctx }) => {
    const [saved, status, facts, securities] = await Promise.all([
      readStoredCredentials(ctx.db, "sec"),
      getSecFactsStatus(ctx.db),
      ctx.db
        .selectDistinct({ id: schema.securityFacts.securityId })
        .from(schema.securityFacts),
      ctx.db
        .select({
          id: schema.securities.id,
          basis: schema.securities.factsBasis,
          confirmed: schema.securities.standinConfirmedAt,
        })
        .from(schema.securities)
        .where(isNotNull(schema.securities.factsCheckedAt)),
    ]);
    const withFacts = new Set(facts.map((f) => f.id));
    return {
      credentials: saved.status,
      lastRun: status.lastRun,
      lastError: status.lastError,
      fundsWithFacts: withFacts.size,
      standInsToConfirm: securities.filter(
        (s) => s.basis === "standin" && s.confirmed === null,
      ).length,
      fundsWithoutSource: securities.filter(
        (s) => s.basis === null && !withFacts.has(s.id),
      ).length,
    };
  }),
});
