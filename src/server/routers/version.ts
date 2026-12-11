/** Version router for creating, listing, restoring, and deleting full database state versions used for undo/backup. */
import { z } from "zod/v4";
import { zId, zInt4 } from "@/lib/utils/zod-fields";
import { TRPCError } from "@trpc/server";
import { and, eq, sql, desc, inArray } from "drizzle-orm";
import { DATA_SETTING_KEYS } from "@/lib/constants/settings-keys";
import {
  createTRPCRouter,
  adminProcedure,
  protectedProcedure,
  versionProcedure,
  getSessionUserLabel,
} from "../trpc";
import * as schema from "@/lib/db/schema";
import { settleFirstRunGate } from "@/server/data/first-run";
import { createVersion, restoreVersion } from "@/lib/db/backup/version-logic";
import { versionRetention } from "@/lib/db/backup/version-retention";
import { tablesLostOnRestore } from "@/lib/db/backup/restore-data-loss";
import { previewedRows } from "@/lib/db/backup/installation-rows";
import { BackupRefusal } from "@/lib/db/backup/backup-refusal";
import {
  VERSION_PREVIEW_WITHHELD_TABLES,
  VERSION_TABLE_NAMES,
} from "@/lib/db/backup/version-tables";
import { upsertSetting } from "@/server/data/settings";

export const versionRouter = createTRPCRouter({
  /** List all versions (metadata only, no JSONB data). */
  list: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({
        id: schema.stateVersions.id,
        name: schema.stateVersions.name,
        description: schema.stateVersions.description,
        versionType: schema.stateVersions.versionType,
        schemaVersion: schema.stateVersions.schemaVersion,
        tableCount: schema.stateVersions.tableCount,
        totalRows: schema.stateVersions.totalRows,
        sizeEstimateBytes: schema.stateVersions.sizeEstimateBytes,
        createdAt: schema.stateVersions.createdAt,
        createdBy: schema.stateVersions.createdBy,
      })
      .from(schema.stateVersions)
      .orderBy(desc(schema.stateVersions.createdAt));
  }),

  /** Get a single version with per-table row counts (no JSONB data), for
   *  the preview: only tables a version holds today (VERSION_TABLE_NAMES).
   *  Version permission: a backup's contents are every table's data. */
  getById: versionProcedure
    .input(z.object({ id: zId }))
    .query(async ({ ctx, input }) => {
      const [version] = await ctx.db
        .select()
        .from(schema.stateVersions)
        .where(eq(schema.stateVersions.id, input.id));

      if (!version) return null;

      const tables = await ctx.db
        .select({
          tableName: schema.stateVersionTables.tableName,
          rowCount: schema.stateVersionTables.rowCount,
        })
        .from(schema.stateVersionTables)
        .where(
          and(
            eq(schema.stateVersionTables.versionId, input.id),
            inArray(schema.stateVersionTables.tableName, VERSION_TABLE_NAMES),
          ),
        );

      return { ...version, tables };
    }),

  /** Preview first 50 rows of a specific table from a version. Version
   *  permission — the rows are any table's data, which elsewhere needs its
   *  own permission — and never a credential table (withheld, count only). */
  getPreview: versionProcedure
    .input(
      z.object({
        versionId: zId,
        tableName: z
          .string()
          .refine((t) => VERSION_TABLE_NAMES.includes(t), "Unknown table"),
      }),
    )
    .query(async ({ ctx, input }) => {
      const [tableData] = await ctx.db
        .select()
        .from(schema.stateVersionTables)
        .where(
          sql`${schema.stateVersionTables.versionId} = ${input.versionId} AND ${schema.stateVersionTables.tableName} = ${input.tableName}`,
        );

      if (!tableData) return { rows: [], rowCount: 0 };
      if (VERSION_PREVIEW_WITHHELD_TABLES.includes(input.tableName))
        return { rows: [], rowCount: tableData.rowCount, withheld: true };

      const shown = previewedRows(input.tableName, tableData.data, {
        asAdmin: ctx.session.user.role === "admin",
      });
      return { rows: shown.slice(0, 50), rowCount: shown.length };
    }),

  /** Create a new manual version. */
  create: versionProcedure
    .input(
      z.object({
        name: z.string().min(1).max(200),
        description: z.string().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return createVersion(ctx.db, {
        name: input.name,
        description: input.description,
        type: "manual",
        createdBy: ctx.session.user.name ?? ctx.session.user.email ?? "unknown", // OIDC may send neither
      });
    }),

  /** Tables a restore of this version would empty (it predates them), for the pre-restore warning. */
  listRestoreDataLoss: versionProcedure
    .input(z.object({ id: zId }))
    .query(async ({ ctx, input }) => {
      const tables = await ctx.db
        .select({ tableName: schema.stateVersionTables.tableName })
        .from(schema.stateVersionTables)
        .where(eq(schema.stateVersionTables.versionId, input.id));
      return tablesLostOnRestore(
        ctx.db,
        tables.map((t) => t.tableName),
        { asAdmin: ctx.session.user.role === "admin" },
      );
    }),

  /** Same check for an uploaded backup file, given only its table names. */
  listImportDataLoss: versionProcedure
    .input(z.object({ tableNames: z.array(z.string().max(100)).max(500) }))
    .query(async ({ ctx, input }) => {
      return tablesLostOnRestore(ctx.db, input.tableNames, {
        asAdmin: ctx.session.user.role === "admin",
      });
    }),

  /** Restore from a version. */
  restore: versionProcedure
    .input(z.object({ id: zId }))
    .mutation(async ({ ctx, input }) => {
      const restored = await restoreVersion(ctx.db, input.id, {
        asAdmin: ctx.session.user.role === "admin",
        user: getSessionUserLabel(ctx.session),
      }).catch((err: unknown) => {
        if (!(err instanceof BackupRefusal)) throw err;
        throw new TRPCError({ code: "BAD_REQUEST", message: err.message });
      });
      await settleFirstRunGate(ctx.db, "restore");
      return restored;
    }),

  /** Delete a version. */
  delete: versionProcedure
    .input(z.object({ id: zId }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .delete(schema.stateVersions)
        .where(eq(schema.stateVersions.id, input.id));
      return { ok: true };
    }),

  /** Read retention setting. */
  getRetention: protectedProcedure.query(async ({ ctx }) => {
    const settings = await ctx.db.select().from(schema.appSettings);
    const setting = settings.find((s) => s.key === "version_retention_count");
    return {
      retentionCount: versionRetention(setting?.value),
    };
  }),

  /** Update retention setting and trigger cleanup. */
  setRetention: versionProcedure
    .input(z.object({ count: zInt4.min(1).max(365) }))
    .mutation(async ({ ctx, input }) => {
      // Upsert the setting
      await upsertSetting(ctx.db, "version_retention_count", input.count);

      // Trigger cleanup of auto versions beyond new retention
      const autoVersions = await ctx.db
        .select({ id: schema.stateVersions.id })
        .from(schema.stateVersions)
        .where(eq(schema.stateVersions.versionType, "auto"))
        .orderBy(desc(schema.stateVersions.createdAt));

      if (autoVersions.length > input.count) {
        const toDelete = autoVersions.slice(input.count);
        for (const v of toDelete) {
          await ctx.db
            .delete(schema.stateVersions)
            .where(eq(schema.stateVersions.id, v.id));
        }
      }

      return { ok: true, retentionCount: input.count };
    }),

  /** Read auto-version schedule setting. */
  getSchedule: protectedProcedure.query(async ({ ctx }) => {
    const settings = await ctx.db.select().from(schema.appSettings);
    const scheduleSetting = settings.find(
      (s) => s.key === "version_auto_schedule",
    );
    const cronSetting = settings.find((s) => s.key === "version_auto_cron");
    return {
      schedule:
        typeof scheduleSetting?.value === "string"
          ? scheduleSetting.value
          : "daily",
      cronExpression:
        typeof cronSetting?.value === "string"
          ? cronSetting.value
          : "0 2 * * *",
    };
  }),

  /** Update auto-version schedule. */
  setSchedule: versionProcedure
    .input(
      z.object({
        schedule: z.enum(["off", "daily", "weekly", "monthly", "custom"]),
        cronExpression: z.string().max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await upsertSetting(ctx.db, "version_auto_schedule", input.schedule);

      // Save custom cron expression if provided
      if (input.cronExpression) {
        await upsertSetting(ctx.db, "version_auto_cron", input.cronExpression);
      }

      return { ok: true, schedule: input.schedule };
    }),

  /** Reset all user data — truncates every table except state_versions, state_version_tables, app_settings, and local_admins, and clears the app_settings keys that describe the data (DATA_SETTING_KEYS). */
  resetAllData: adminProcedure
    .input(z.object({ confirmation: z.literal("delete") }))
    .mutation(async ({ ctx }) => {
      // Get all public tables
      const { listTablesSQL, truncateTables, queryRaw } =
        await import("@/lib/db/compat");
      const tables = await queryRaw<{ tablename: string }>(
        ctx.db,
        listTablesSQL(),
      );

      // Preserve versioning + app config, and local_admins: wiping app auth while
      // onboarding_completed survives would reopen createLocalAdmin to anyone.
      const preserve = new Set([
        "state_versions",
        "state_version_tables",
        "app_settings",
        "local_admins",
      ]);

      // Truncate all user data tables
      const toTruncate = tables
        .map((r) => r.tablename)
        .filter((t) => !preserve.has(t));

      // One transaction: a failure part-way must not leave half the
      // tables wiped. The settings that point at the wiped rows (active
      // profile ids, milestone history, sync state) go with them.
      await ctx.db.transaction(async (tx) => {
        if (toTruncate.length > 0) await truncateTables(tx, toTruncate);
        await tx
          .delete(schema.appSettings)
          .where(inArray(schema.appSettings.key, [...DATA_SETTING_KEYS]));
      });
      // Reference data (tax tables, limits) isn't user data: put it back
      // rather than leave it empty until the next start.
      const { reconcileReferenceData } =
        await import("@/lib/db/migrate/reference-data");
      await reconcileReferenceData(ctx.db);
      await settleFirstRunGate(ctx.db, "reset");

      return { ok: true, tablesCleared: toTruncate.length };
    }),

  /** Check if a pre-upgrade backup banner should be shown. */
  getUpgradeBanner: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await ctx.db
      .select({ value: schema.appSettings.value })
      .from(schema.appSettings)
      .where(eq(schema.appSettings.key, "pre_upgrade_backup"));
    if (!row) return null;
    const data = row.value;
    if (
      typeof data !== "object" ||
      data === null ||
      typeof (data as Record<string, unknown>).path !== "string" ||
      typeof (data as Record<string, unknown>).createdAt !== "string"
    ) {
      return null;
    }
    const { path: backupPath, createdAt } = data as {
      path: string;
      createdAt: string;
    };
    return { backupPath, createdAt };
  }),

  /** Dismiss the upgrade banner by removing the app_settings flag. */
  dismissUpgradeBanner: versionProcedure.mutation(async ({ ctx }) => {
    await ctx.db
      .delete(schema.appSettings)
      .where(eq(schema.appSettings.key, "pre_upgrade_backup"));
    return { ok: true };
  }),
});
