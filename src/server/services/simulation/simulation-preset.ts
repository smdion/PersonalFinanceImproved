/**
 * What a Simulation preset means, for every reader. A named preset sets returns, volatility,
 * glide path (else `glide_path_allocations`), inflation spread and clamps; Custom is the table
 * values unadjusted. Saved asset-class changes (`mc_asset_class_overrides`) apply on top.
 */
import { eq } from "drizzle-orm";
import {
  SK_SIMULATION_CUSTOM_CLAMP_BOUNDS,
  SK_SIMULATION_PRESET,
} from "@/lib/constants/settings-keys";
import * as schema from "@/lib/db/schema";
import type { GlidePathEntry } from "@/lib/pure/simulation/random";
import {
  DEFAULT_SIMULATION,
  SIMULATION_PRESET_KEYS,
  SIMULATION_RETURN_CLAMP_MAX,
  SIMULATION_RETURN_CLAMP_MIN,
  type SimulationPresetKey,
} from "@/lib/constants";
import { glidePathFromRows } from "@/lib/pure/simulation/stock-share";
import { toNumber } from "@/lib/utils/numbers";
import type { Db } from "@/lib/db";
import { firstRow } from "@/lib/utils/first-row";
import { loadStoredSetting, readStoredSetting } from "@/lib/db/stored-setting";
import { z } from "zod/v4";
import type { assetClassOverrideSchema } from "@/lib/db/shapes/asset-class-override";

type AssetClassOverride = z.infer<typeof assetClassOverrideSchema>;

/** The stored shapes, as `updateClampBounds` and `updateAssetClassOverrides`
 *  write them. */
const customClampBounds = z.looseObject({
  returnClampMin: z.number(),
  returnClampMax: z.number(),
});
const assetClassOverrides: z.ZodType<AssetClassOverride[]> = z.array(
  z.looseObject({
    id: z.number(),
    meanReturn: z.number().optional(),
    stdDev: z.number().optional(),
  }),
);

/** The preset the Retirement page runs, from app_settings rows already read: the household's
 *  saved one, Default when none is saved or this version doesn't know it (as the page reads it). */
export function savedPresetKey(
  rows: readonly { key: string; value: unknown }[],
): SimulationPresetKey {
  const row = rows.find((r) => r.key === SK_SIMULATION_PRESET);
  const saved = row && readStoredSetting(row.key, row.value, presetKey);
  return presetKey.safeParse(saved).data ?? DEFAULT_SIMULATION.preset;
}
const presetKey = z.enum(SIMULATION_PRESET_KEYS);

/** The household's saved asset-class changes; `[]` when none. */
export async function loadSavedAssetOverrides(
  db: Db,
): Promise<AssetClassOverride[]> {
  const key = "mc_asset_class_overrides";
  return (await loadStoredSetting(db, key, assetClassOverrides)) ?? [];
}

export type SimulationPreset = {
  key: SimulationPresetKey;
  isCustom: boolean;
  /** Custom always; a named preset only when its row exists. */
  found: boolean;
  label: string;
  description: string | null;
  returnMultiplier: number;
  volMultiplier: number;
  inflationStdDev: number | null;
  returnClampMin: number;
  returnClampMax: number;
  glidePath: GlidePathEntry[];
  returnOverrides: ReadonlyMap<number, number>;
  savedAssetOverrides: AssetClassOverride[];
};

export async function loadSimulationPreset(
  db: Db,
  key: SimulationPresetKey,
): Promise<SimulationPreset> {
  const isCustom = key === "custom";
  const p = schema.simulationPresets;
  const [presetRow, customRows, savedOverrides, customClamps] =
    await Promise.all([
      isCustom
        ? Promise.resolve(undefined)
        : db.select().from(p).where(eq(p.key, key)).then(firstRow),
      db.select().from(schema.glidePathAllocations),
      loadSavedAssetOverrides(db),
      // Custom has no preset row: its bounds are a setting.
      isCustom
        ? loadStoredSetting(
            db,
            SK_SIMULATION_CUSTOM_CLAMP_BOUNDS,
            customClampBounds,
          )
        : Promise.resolve(undefined),
    ]);
  const [presetGlide, presetReturns] = presetRow
    ? await Promise.all([
        db
          .select()
          .from(schema.simulationPresetGlidePaths)
          .where(eq(schema.simulationPresetGlidePaths.presetId, presetRow.id)),
        db
          .select()
          .from(schema.simulationPresetReturnOverrides)
          .where(
            eq(schema.simulationPresetReturnOverrides.presetId, presetRow.id),
          ),
      ])
    : [[], []];
  return {
    key,
    isCustom,
    found: isCustom || presetRow !== undefined,
    label: presetRow?.label ?? "Custom",
    description: presetRow?.description ?? null,
    returnMultiplier: presetRow ? toNumber(presetRow.returnMultiplier) : 1,
    volMultiplier: presetRow ? toNumber(presetRow.volMultiplier) : 1,
    inflationStdDev: presetRow ? toNumber(presetRow.inflationStdDev) : null,
    returnClampMin: presetRow
      ? toNumber(presetRow.returnClampMin)
      : (customClamps?.returnClampMin ?? SIMULATION_RETURN_CLAMP_MIN),
    returnClampMax: presetRow
      ? toNumber(presetRow.returnClampMax)
      : (customClamps?.returnClampMax ?? SIMULATION_RETURN_CLAMP_MAX),
    glidePath: glidePathFromRows(
      presetGlide.length > 0 ? presetGlide : customRows,
    ),
    returnOverrides: new Map(
      presetReturns.map((r) => [r.assetClassId, toNumber(r.meanReturn)]),
    ),
    savedAssetOverrides: savedOverrides,
  };
}

/**
 * The asset classes under a preset. Precedence: `overrides` (the run's, then saved) > preset
 * return overrides > preset multiplier (0.5 when it is zero) > table values.
 */
export function presetAssetClasses<
  T extends { id: number; name: string; meanReturn: number; stdDev: number },
>(
  base: readonly T[],
  preset: SimulationPreset,
  runOverrides: readonly AssetClassOverride[] = [],
) {
  const byId = new Map(preset.savedAssetOverrides.map((o) => [o.id, o]));
  for (const o of runOverrides) byId.set(o.id, o);
  const hasReturnOverrides = preset.returnOverrides.size > 0;
  return base.map((ac) => {
    const own = byId.get(ac.id);
    return {
      id: ac.id,
      name: ac.name,
      meanReturn:
        own?.meanReturn ??
        (hasReturnOverrides
          ? (preset.returnOverrides.get(ac.id) ??
            ac.meanReturn * (preset.returnMultiplier || 0.5))
          : preset.isCustom
            ? ac.meanReturn
            : ac.meanReturn * preset.returnMultiplier),
      stdDev:
        own?.stdDev ??
        (preset.isCustom ? ac.stdDev : ac.stdDev * preset.volMultiplier),
    };
  });
}
