/**
 * Community tax-data updates (server/services/tax/tax-data-sync.ts): status, last check, and admin
 * review/Apply/Dismiss of a waiting update; Apply refuses if the figures changed since review.
 */
import { createHash } from "crypto";
import { z } from "zod/v4";
import { zInt4 } from "@/lib/utils/zod-fields";
import { and, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  protectedProcedure,
  adminProcedure,
  getSessionUserLabel,
} from "../../trpc";
import * as schema from "@/lib/db/schema";
import {
  applyCommunityTaxData,
  previewCommunityTaxData,
  readTaxDataFile,
} from "@/lib/db/migrate/reference-data";
import { verifyTaxDataSignature } from "@/lib/tax-data/signature";
import { checkTaxDataFile } from "@/lib/tax-data/checked-file";
import { describeTaxDataChanges } from "@/lib/tax-data/describe";
import { getValidCronSecret } from "@/lib/auth/cron";
import {
  checkForTaxDataUpdate,
  lastTaxDataCheck,
  setTaxDataSyncEnabled,
  taxDataSyncOffReason,
} from "@/server/services/tax/tax-data-sync";
import type { Db } from "@/lib/db";
import { writeStamp } from "@/lib/utils/clock";

/** The waiting update (the newest pending one above everything this
 *  install has applied or ships), or null. */
export async function pendingUpdate(db: Db) {
  const shipped = readTaxDataFile().dataVersion;
  const rows = await db
    .select()
    .from(schema.taxDataUpdates)
    .orderBy(desc(schema.taxDataUpdates.dataVersion));
  const applied = Math.max(
    shipped,
    ...rows.filter((r) => r.status === "applied").map((r) => r.dataVersion),
  );
  return (
    rows.find((r) => r.status === "pending" && r.dataVersion > applied) ?? null
  );
}

/** The stored file, verified and checked again. */
function verifiedFile(row: { fileText: string; signature: string }) {
  if (!verifyTaxDataSignature(row.fileText, row.signature))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The stored update no longer verifies — it can't be applied.",
    });
  const { file, problems } = checkTaxDataFile(JSON.parse(row.fileText), {
    unknownKeys: "ignore",
    citations: "lenient",
  });
  if (!file)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `The update fails its checks: ${problems[0]}`,
    });
  return file;
}

const diffHash = (changes: unknown) =>
  createHash("sha256").update(JSON.stringify(changes)).digest("hex");

/** One "Check now" a minute, across the install. */
let lastManualCheck = 0;

export const taxDataSyncProcedures = {
  taxDataSync: createTRPCRouter({
    /** On/off, the last check, and a summary of any waiting update. */
    getStatus: protectedProcedure.query(async ({ ctx }) => {
      const off = await taxDataSyncOffReason(ctx.db);
      const pending = await pendingUpdate(ctx.db);
      return {
        enabled: off === null,
        offReason: off,
        cronConfigured: !!getValidCronSecret(),
        lastCheck: await lastTaxDataCheck(ctx.db),
        pending: pending
          ? {
              dataVersion: pending.dataVersion,
              fetchedAt: pending.fetchedAt,
            }
          : null,
      };
    }),

    /** What the waiting update would change, and a hash to approve it by. */
    computePreview: protectedProcedure.query(async ({ ctx }) => {
      const pending = await pendingUpdate(ctx.db);
      if (!pending) return null;
      const file = verifiedFile(pending);
      const changes = await previewCommunityTaxData(ctx.db, file);
      return {
        dataVersion: pending.dataVersion,
        years: Object.keys(file.years).map(Number),
        diffHash: diffHash(changes),
        changes: describeTaxDataChanges(changes, file),
      };
    }),

    setEnabled: adminProcedure
      .input(z.object({ enabled: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        await setTaxDataSyncEnabled(ctx.db, input.enabled);
      }),

    /**
     * Check for a community update now, even with the setting off (the operator and demo switches
     * still hold); at most once a minute. Returns the check's result.
     */
    checkNow: adminProcedure.mutation(async ({ ctx }) => {
      if (Date.now() - lastManualCheck < 60_000)
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Checked less than a minute ago — try again shortly.",
        });
      lastManualCheck = Date.now();
      return checkForTaxDataUpdate(ctx.db, { force: true });
    }),

    /** Apply the reviewed update, exactly as reviewed. */
    approve: adminProcedure
      .input(z.object({ dataVersion: zInt4, diffHash: z.string() }))
      .mutation(async ({ ctx, input }) => {
        const pending = await pendingUpdate(ctx.db);
        if (!pending || pending.dataVersion !== input.dataVersion)
          throw new TRPCError({
            code: "CONFLICT",
            message: "That update is no longer waiting — refresh the page.",
          });
        const file = verifiedFile(pending);
        const before = await previewCommunityTaxData(ctx.db, file);
        if (diffHash(before) !== input.diffHash)
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "The figures changed since you reviewed them — review the update again.",
          });
        const changes = await applyCommunityTaxData(ctx.db, file);
        await ctx.db
          .update(schema.taxDataUpdates)
          .set({
            status: "applied",
            decidedBy: getSessionUserLabel(ctx.session),
            decidedAt: writeStamp(),
          })
          .where(
            and(
              eq(schema.taxDataUpdates.dataVersion, pending.dataVersion),
              eq(schema.taxDataUpdates.status, "pending"),
            ),
          );
        return { changed: changes.length };
      }),

    /** Dismiss the waiting update of that version, recording who decided. */
    dismiss: adminProcedure
      .input(z.object({ dataVersion: zInt4 }))
      .mutation(async ({ ctx, input }) => {
        await ctx.db
          .update(schema.taxDataUpdates)
          .set({
            status: "dismissed",
            decidedBy: getSessionUserLabel(ctx.session),
            decidedAt: writeStamp(),
          })
          .where(
            and(
              eq(schema.taxDataUpdates.dataVersion, input.dataVersion),
              eq(schema.taxDataUpdates.status, "pending"),
            ),
          );
      }),
  }),
};
