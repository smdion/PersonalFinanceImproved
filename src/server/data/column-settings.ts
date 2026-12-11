import { and, eq, isNull } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { Db, DbOrTx } from "@/lib/db";
import {
  SK_BUDGET_ACTIVE_COLUMN,
  SK_EFUND_BUDGET_COLUMN,
} from "@/lib/constants/settings-keys";
import { pickActiveBudgetProfile } from "@/lib/pure/budget/active-profile";
import { resolveRetirementBudget } from "@/lib/pure/budget/retirement-budget";
import {
  relocationParamsAfterColumnRemoval,
  shiftColumnAfterRemoval,
} from "@/lib/pure/budget/column-removal";
import { resolveSyncTarget } from "@/lib/pure/budget/sync-target";
import { storedInteger } from "@/lib/utils/stored-integer";
import { lockedRow } from "./lock-row";
import { mergeSettingAtomically } from "./settings";

/** After column `removed` leaves a profile, moves each stored column setting
 *  that belongs to it, so it names the column it did. A setting belongs to the
 *  profile its reader resolves it against; an unreadable value stays. */
export async function shiftStoredColumnSettings(
  tx: DbOrTx,
  profileId: number,
  removed: number,
  remaining: number,
): Promise<void> {
  const profiles = await tx.select().from(schema.budgetProfiles);
  const shift = (stored: unknown): number | null => {
    const column = storedInteger(stored, null);
    if (column === null) return null;
    const shifted = shiftColumnAfterRemoval(column, removed, remaining);
    return shifted === column ? null : shifted;
  };
  // The merge nests in the caller's transaction as a savepoint.
  const shiftSetting = (key: string) =>
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a transaction handle runs the one-step merge
    mergeSettingAtomically(tx as Db, key, shift);

  const connections = await tx.select().from(schema.apiConnections);
  for (const connection of connections) {
    const column = connection.linkedColumnIndex;
    if (column === null) continue;
    if (resolveSyncTarget(connection, profiles).profile?.id !== profileId)
      continue;
    const shifted = shiftColumnAfterRemoval(column, removed, remaining);
    if (shifted === column) continue;
    await tx
      .update(schema.apiConnections)
      .set({ linkedColumnIndex: shifted })
      .where(
        and(
          eq(schema.apiConnections.id, connection.id),
          eq(schema.apiConnections.linkedColumnIndex, column),
        ),
      );
  }

  if (pickActiveBudgetProfile(profiles)?.id === profileId) {
    await shiftSetting(SK_BUDGET_ACTIVE_COLUMN);
    await shiftSetting(SK_EFUND_BUDGET_COLUMN);
  }

  const retirementProfiles = await tx.select().from(schema.retirementProfiles);
  for (const retirement of retirementProfiles) {
    const column = retirement.retirementBudgetColumn;
    if (column === null) continue;
    const picked = retirement.retirementBudgetProfileId;
    // A pick naming a gone profile leaves its column unread.
    const budget = resolveRetirementBudget(retirement, profiles);
    if (budget.pickGone || budget.profile?.id !== profileId) continue;
    const shifted = shiftColumnAfterRemoval(column, removed, remaining);
    if (shifted === column) continue;
    await tx
      .update(schema.retirementProfiles)
      .set({ retirementBudgetColumn: shifted })
      .where(
        and(
          eq(schema.retirementProfiles.id, retirement.id),
          eq(schema.retirementProfiles.retirementBudgetColumn, column),
          picked === null
            ? isNull(schema.retirementProfiles.retirementBudgetProfileId)
            : eq(schema.retirementProfiles.retirementBudgetProfileId, picked),
        ),
      );
  }

  await shiftRelocationScenarioColumns(tx, profileId, removed, remaining);
}

/** Each saved relocation scenario's budget columns that name the profile: the
 *  row read under its lock, by ascending id, and written back with only those
 *  columns moved. */
async function shiftRelocationScenarioColumns(
  tx: DbOrTx,
  profileId: number,
  removed: number,
  remaining: number,
): Promise<void> {
  const scenarios = await tx
    .select({ id: schema.relocationScenarios.id })
    .from(schema.relocationScenarios)
    .orderBy(schema.relocationScenarios.id);
  for (const { id } of scenarios) {
    const row = await lockedRow(tx, schema.relocationScenarios, id);
    if (!row) continue;
    const params = relocationParamsAfterColumnRemoval(
      row.params,
      profileId,
      removed,
      remaining,
    );
    if (params === null) continue;
    await tx
      .update(schema.relocationScenarios)
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the stored params with only their budget columns moved; every other field as stored
      .set({ params: params as typeof row.params })
      .where(eq(schema.relocationScenarios.id, id));
  }
}
