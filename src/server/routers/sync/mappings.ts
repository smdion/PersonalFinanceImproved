/** Sync mappings router for managing account-level mappings between budget API accounts and local portfolio/asset tracking accounts. */

import { z } from "zod/v4";
import { zId, zMoneyNumber } from "@/lib/utils/zod-fields";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { adminProcedure, createTRPCRouter, syncProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import { getLatestSnapshotId } from "@/server/data/snapshots";
import type { AccountMapping } from "@/lib/db/schema";
import { getApiConnection } from "@/lib/budget-api";
import { requireBudgetClient } from "@/server/services/budget/budget-client";
import {
  allowedDirectionsForMapping,
  isPullMapping,
  localTargetsPulledTwice,
  mappingsWithTypedIds,
  remotesPulledTwice,
} from "@/lib/pure/sync/account-mapping";
import { clearUnmappedPulledBalances } from "@/server/services/sync/apply-pull-mapping";
import {
  accountMappingInputSchema,
  sortSentAccountMappings,
  type SentAccountMappings,
} from "@/lib/db/stored-account-mappings";
import { lockAccountMappings } from "@/server/data/lock-row";
import { pushSnapshotToBudgetApi } from "@/server/services/sync/budget-api-push";
import { formatList } from "@/lib/utils/format-list";
import { serviceEnum } from "./_shared";
import { toDecimalColumn } from "@/lib/utils/math";
import { firstRow } from "@/lib/utils/first-row";
import {
  noConnectionRefusal,
  savedMappingsRefusal,
} from "@/lib/config/display-labels";

/** A mapping names its Ledgr account: a `localId`, or a typed id. */
const namesTarget = (m: AccountMapping) =>
  !!m.localId ||
  m.performanceAccountId != null ||
  m.assetId != null ||
  m.debtId != null ||
  m.loanId != null;

/** Why a mapping's direction isn't allowed for its target, or null when it
 *  is. Names the account by its localName, never a raw id. */
function disallowedDirectionMessage(m: AccountMapping): string | null {
  const allowed = allowedDirectionsForMapping(m);
  if (allowed.includes(m.syncDirection)) return null;
  return `${m.localName} can only be synced ${allowed.join(" or ")}, not ${m.syncDirection}`;
}

/** The indexes of the mappings a save-check issue is about, in its params. */
const issueEntriesSchema = z.object({ entries: z.array(z.number()) });

/** The checks a save runs on the mappings this version reads. */
const readableMappingsSchema = z
  .array(accountMappingInputSchema)
  .superRefine((mappings, c) => {
    const issue = (message: string, entries: number[]) =>
      c.addIssue({ code: "custom", message, params: { entries } });
    // Each target takes only some directions (a portfolio account is
    // push only, Cash/Credit Card/debts pull only).
    mappings.forEach((m, index) => {
      const message = disallowedDirectionMessage(m);
      if (message) issue(message, [index]);
    });
    // Each names its Ledgr account by id (a name alone is no target).
    mappings.forEach((m, index) => {
      if (!namesTarget(m))
        issue(`${m.localName} names no Ledgr account — pick one for it`, [
          index,
        ]);
    });
    // One pulled balance per budget account: pulled into two places
    // (a credit card and a debt, say) it would count twice.
    for (const remote of remotesPulledTwice(mappings)) {
      const pulling = mappings.flatMap((m, index) =>
        m.remoteAccountId === remote && isPullMapping(m) ? [{ m, index }] : [],
      );
      const entries = pulling.map((p) => p.index);
      const places = new Set(pulling.map((p) => p.m.localName));
      const into =
        places.size > 1 ? formatList([...places]) : `${[...places][0]} twice`;
      issue(
        `One budget account is pulled into ${into} — keep one pull mapping for it`,
        entries,
      );
    }
    // One pulled balance per Ledgr row: two would overwrite each
    // other every sync, the last one silently winning.
    for (const { target, entries } of localTargetsPulledTwice(mappings)) {
      const name =
        mappings.find((m) => m.localId === target)?.localName ?? target;
      issue(
        `${name} is pulled from more than one budget account — keep one pull mapping for it`,
        entries,
      );
    }
  });

/** The list an edit sends, sorted against the stored list, and the save's
 *  refusal of it (null when it passes). A stored entry this version can't read
 *  is kept when sent back as stored; a changed or broken entry is refused. */
function sortedSentMappings(
  mappings: readonly unknown[],
  stored: readonly AccountMapping[],
): {
  sent: SentAccountMappings;
  refusal: TRPCError | null;
  issueParams: readonly unknown[];
} {
  const sent = sortSentAccountMappings(mappings, stored);
  const [refused] = sent.refused;
  if (refused?.newerValue) {
    const message = `${refused.name} has a sync setting this version of Ledgr can't read — update Ledgr to change it`;
    const refusal = new TRPCError({ code: "BAD_REQUEST", message });
    return { sent, refusal, issueParams: [] };
  }
  const error =
    refused?.error ?? readableMappingsSchema.safeParse(sent.readable).error;
  if (!error) return { sent, refusal: null, issueParams: [] };
  const refusal = new TRPCError({
    code: "BAD_REQUEST",
    message: error.issues.map((i) => i.message).join("; "),
    cause: error,
  });
  const issueParams = error.issues.map((i) =>
    "params" in i ? i.params : undefined,
  );
  return { sent, refusal, issueParams };
}

/** The list an edit sends, sorted, once the save's checks pass (`keptNotes`
 *  names each stored entry kept as stored). */
function checkedSentMappings(
  mappings: readonly unknown[],
  stored: readonly AccountMapping[],
): SentAccountMappings {
  const { sent, refusal } = sortedSentMappings(mappings, stored);
  if (refusal) throw refusal;
  return sent;
}

/** checkedSentMappings for the stored list plus one new mapping, read last:
 *  when no issue is about the new mapping, the refusal names the saved
 *  mappings as its cause. An entry refused unread counts as the new one's. */
function checkedAddedMappings(
  mappings: readonly unknown[],
  stored: readonly AccountMapping[],
): void {
  const checked = sortedSentMappings(mappings, stored);
  const { sent, refusal: error } = checked;
  if (!error) return;
  const added = sent.readable.length - 1;
  const savedOnly =
    sent.refused.length === 0 &&
    checked.issueParams.every((params) => {
      const read = issueEntriesSchema.safeParse(params);
      return read.success && !read.data.entries.includes(added);
    });
  if (!savedOnly) throw error;
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: savedMappingsRefusal(error.message),
    cause: error,
  });
}

export const syncMappingsRouter = createTRPCRouter({
  /** Update account mappings for a service (works pre-activation). */
  updateAccountMappings: adminProcedure
    .input(
      z.object({
        service: serviceEnum,
        mappings: z.array(z.unknown()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { before, sent } = await ctx.db.transaction(async (tx) => {
        await lockAccountMappings(tx);
        const before = await getApiConnection(tx, input.service);
        const sent = checkedSentMappings(
          input.mappings,
          before?.accountMappings ?? [],
        );
        await tx
          .update(schema.apiConnections)
          .set({ accountMappings: sent.toSave })
          .where(eq(schema.apiConnections.service, input.service));
        return { before, sent };
      });
      const typed = mappingsWithTypedIds(sent.readable);
      await clearUnmappedPulledBalances(ctx.db);
      // Mapping a home's value is the choice to use it, once. After that
      // pulls leave the household's purchase/estimated setting alone.
      const hadValue = new Set(
        mappingsWithTypedIds(before?.accountMappings ?? []).flatMap((m) =>
          m.loanMapType === "propertyValue" && m.loanId != null
            ? [m.loanId]
            : [],
        ),
      );
      for (const m of typed)
        if (
          m.loanMapType === "propertyValue" &&
          m.loanId != null &&
          isPullMapping(m) &&
          !hadValue.has(m.loanId)
        )
          await ctx.db
            .update(schema.mortgageLoans)
            .set({ usePurchaseOrEstimated: "estimated" })
            .where(eq(schema.mortgageLoans.id, m.loanId));

      return { ok: true, notes: sent.keptNotes };
    }),

  /** Create a new Ledgr asset item and add a mapping to a tracking account. */
  createAssetAndMap: adminProcedure
    .input(
      z.object({
        service: serviceEnum,
        assetName: z.string().min(1),
        balance: zMoneyNumber,
        remoteAccountId: z.string().min(1),
        syncDirection: z.enum(["pull", "push", "both"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const currentYear = ctx.scope.asOf.getFullYear();
      const service = input.service.toUpperCase();
      const note = `Created from ${service} tracking account`;
      const value = toDecimalColumn(
        input.balance,
        "a tracking account balance",
      );
      await ctx.db.transaction(async (tx) => {
        await lockAccountMappings(tx);
        // Create or update the asset item
        const insertResult = await tx
          .insert(schema.otherAssetItems)
          .values({ name: input.assetName, year: currentYear, value, note })
          .onConflictDoUpdate({
            target: [schema.otherAssetItems.name, schema.otherAssetItems.year],
            set: { value, note },
          })
          .returning({ id: schema.otherAssetItems.id });

        const assetId = insertResult[0]?.id;
        if (!assetId) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Failed to create asset item",
          });
        }

        // The list with the new mapping passes an edit's save checks.
        const conn = await getApiConnection(tx, input.service);
        const stored = conn?.accountMappings ?? [];
        const mappings: AccountMapping[] = [
          ...stored,
          {
            localId: `asset:${assetId}`,
            localName: input.assetName,
            remoteAccountId: input.remoteAccountId,
            syncDirection: input.syncDirection,
            assetId,
          },
        ];
        checkedAddedMappings(mappings, stored);
        const saved = await tx
          .update(schema.apiConnections)
          .set({ accountMappings: mappings })
          .where(eq(schema.apiConnections.service, input.service))
          .returning({ id: schema.apiConnections.id });
        // No connection row: the asset is rolled back with the mapping.
        if (saved.length === 0)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: noConnectionRefusal(input.service, ctx.scope.can),
          });
      });

      return { ok: true };
    }),

  /**
   * Re-push an existing snapshot: deletes its snapshot:{id}-tagged transactions on mapped
   * tracking accounts, then posts fresh deltas against live balances. A non-latest
   * snapshot requires `confirmNonLatest` after warning the user.
   */
  resyncPortfolioPush: syncProcedure
    .input(
      z.object({
        snapshotId: zId,
        confirmNonLatest: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const asOfDate = ctx.scope.asOf;
      const { service: active, client } = await requireBudgetClient(ctx);

      const conn = await getApiConnection(ctx.db, active);
      const mappings = conn?.accountMappings ?? [];
      if (mappings.length === 0) {
        return {
          posted: 0,
          skipped: 0,
          cleaned: 0,
          message: "No account mappings configured",
        };
      }

      const snapshot = await ctx.db
        .select()
        .from(schema.portfolioSnapshots)
        .where(eq(schema.portfolioSnapshots.id, input.snapshotId))
        .then(firstRow);
      if (!snapshot) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Snapshot ${input.snapshotId} not found`,
        });
      }

      // A push sets an ABSOLUTE balance, so resyncing an older snapshot would
      // overwrite today's tracking balance with stale totals: only the latest
      // resyncs without an explicit confirm.
      const isLatest = (await getLatestSnapshotId(ctx.db)) === snapshot.id;
      if (!isLatest && !input.confirmNonLatest) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Resyncing a non-latest snapshot causes historical drift in budget tracking-account balances. Confirm to proceed.",
        });
      }

      const result = await pushSnapshotToBudgetApi({
        db: ctx.db,
        snapshotId: snapshot.id,
        snapshotDate: snapshot.snapshotDate,
        mappings,
        client,
        mode: "resync",
        asOfDate,
      });

      return {
        posted: result.groupsPosted,
        skipped: result.groupsSkipped,
        cleaned: result.groupsCleaned,
      };
    }),
});
