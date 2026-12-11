/**
 * A stored value (app_settings, a jsonb or varchar column) checked once against
 * its writer's shape: a refused one is logged and read as stored, or left out
 * of the settings list when the setting holds a closed set.
 */
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import type { DbOrTx } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { SIMULATION_PRESET_KEYS } from "@/lib/constants";
import {
  SK_DATA_BROWSER_TABLE,
  SK_ONBOARDING_COMPLETED,
  SK_SIMULATION_PRESET,
} from "@/lib/constants/settings-keys";
import { KNOWN_TABLE_NAMES } from "@/lib/db/backup/version-tables";
import { BUDGET_CHANGES_COPIED_KEY } from "@/lib/db/migrate/v0112-budget-changes";
import { RETIREMENT_BUDGET_KEYS } from "@/lib/db/migrate/v0112-retirement-budget";
import { BONUS_DESTINATIONS_KEY } from "@/lib/db/migrate/v0810-profile-sets";
import {
  passOnAsStored,
  readStoredShape,
  storedValueLog,
  type StoredShapeRead,
} from "@/lib/db/stored-shape";

/** The stored value itself (`readStoredShape`). `source` names it in the
 *  log (`app_settings.<key>`, `<table>.<column>`); a refused value is logged
 *  once per process per source and passed on as stored. */
export function readStoredValue<S extends z.ZodType>(
  source: string,
  value: unknown,
  shape: S,
): z.output<S> {
  return passOnAsStored(checkStoredValue(source, value, shape));
}

function checkStoredValue<S extends z.ZodType>(
  source: string,
  value: unknown,
  shape: S,
): StoredShapeRead<z.output<S>> {
  return readStoredShape(value, shape, storedValueLog(source));
}

/** An app_settings value, read as `readStoredValue` reads one. */
export function readStoredSetting<S extends z.ZodType>(
  key: string,
  value: unknown,
  shape: S,
): z.output<S> {
  return readStoredValue(`app_settings.${key}`, value, shape);
}

/** The settings that hold one value of a closed set: their writer's shape. */
export const CLOSED_SET_SETTINGS: Record<string, z.ZodType> = {
  [SK_SIMULATION_PRESET]: z.enum(SIMULATION_PRESET_KEYS),
  [SK_DATA_BROWSER_TABLE]: z.enum(KNOWN_TABLE_NAMES),
};

/** Keys a restore converter reads or removes: a setting write refuses them. */
const CONVERTER_SETTING_KEYS: readonly string[] = [
  ...RETIREMENT_BUDGET_KEYS,
  BUDGET_CHANGES_COPIED_KEY,
  BONUS_DESTINATIONS_KEY,
];

/** A key a setting write can name. */
export const writableSettingKey = z
  .string()
  .min(1)
  .refine((key) => !CONVERTER_SETTING_KEYS.includes(key), {
    message: "This setting has moved: reload the page.",
  })
  // The first-admin gate: only onboarding and settleFirstRunGate write it.
  .refine((key) => key !== SK_ONBOARDING_COMPLETED, {
    message: "Only onboarding, a reset, a restore or an import sets this.",
  });

type SettingRow = { key: string; value: unknown };

/** The app_settings rows as listed. A closed-set setting whose value this
 *  version doesn't know (a newer Ledgr's) is logged once and left out, so it
 *  reads as unset (its default); the stored row stays. */
export function readableSettingRows<R extends SettingRow>(rows: R[]): R[] {
  return rows.filter((row) => {
    const shape = CLOSED_SET_SETTINGS[row.key];
    const source = `app_settings.${row.key}`;
    return !shape || checkStoredValue(source, row.value, shape).fits;
  });
}

/** The setting under `key`, read and checked; undefined when unset. */
export async function loadStoredSetting<S extends z.ZodType>(
  db: DbOrTx,
  key: string,
  shape: S,
): Promise<z.output<S> | undefined> {
  const [row] = await db
    .select({ value: schema.appSettings.value })
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, key));
  return row && readStoredSetting(key, row.value, shape);
}

const stampShape = z.string().optional();

/** A date-time stamp setting (`performance_last_updated`, …); undefined
 *  when unset. */
export function loadStoredStamp(
  db: DbOrTx,
  key: string,
): Promise<string | undefined> {
  return loadStoredSetting(db, key, stampShape);
}

/** A date-time stamp setting (`performance_last_updated`, …) from rows
 *  already loaded; undefined when unset. */
export function findStoredStamp(
  rows: readonly { key: string; value: unknown }[],
  key: string,
): string | undefined {
  return readStoredSetting(
    key,
    rows.find((r) => r.key === key)?.value,
    stampShape,
  );
}

/** A stamp setting's stored value, checked: for a reader that sets a
 *  refused stamp aside instead of passing it on. */
export function checkStoredStamp(
  key: string,
  value: unknown,
): StoredShapeRead<string | undefined> {
  return checkStoredValue(`app_settings.${key}`, value, stampShape);
}
