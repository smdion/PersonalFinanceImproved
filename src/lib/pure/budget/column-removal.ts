import { isRecord } from "@/lib/utils/is-record";
import { storedInteger } from "@/lib/utils/stored-integer";

/** A stored column index once column `removed` is gone, `remaining` left.
 *  A later column moves back one; the removed one keeps its index (the next
 *  column's now), kept inside the columns; an earlier one, or below 0, stays. */
export function shiftColumnAfterRemoval(
  column: number,
  removed: number,
  remaining: number,
): number {
  if (column < 0 || column < removed) return column;
  const shifted = column > removed ? column - 1 : column;
  return Math.min(shifted, remaining - 1);
}

type StoredObject = Record<string, unknown>;

/** Saved relocation params once column `removed` leaves profile `profileId`
 *  (`remaining` left): each budget column beside a profile id naming it moves.
 *  Null when nothing moves; every other field, and anything unreadable, stays. */
export function relocationParamsAfterColumnRemoval(
  params: unknown,
  profileId: number,
  removed: number,
  remaining: number,
): StoredObject | null {
  if (!isRecord(params)) return null;
  // The same object back when its column doesn't move.
  const shiftPair = (
    entry: StoredObject,
    profileKey: string,
    columnKey: string,
  ): StoredObject => {
    if (storedInteger(entry[profileKey], null) !== profileId) return entry;
    const column = storedInteger(entry[columnKey], null);
    if (column === null) return entry;
    const shifted = shiftColumnAfterRemoval(column, removed, remaining);
    return shifted === column ? entry : { ...entry, [columnKey]: shifted };
  };
  let next = shiftPair(params, "currentProfileId", "currentBudgetColumn");
  next = shiftPair(next, "relocationProfileId", "relocationBudgetColumn");
  // A year adjustment's pair is its `budget` value.
  const shiftBudget = (adjustment: unknown): unknown => {
    if (!isRecord(adjustment) || !isRecord(adjustment.budget))
      return adjustment;
    const budget = shiftPair(adjustment.budget, "profileId", "column");
    return budget === adjustment.budget
      ? adjustment
      : { ...adjustment, budget };
  };
  const adjustments = next.yearAdjustments;
  if (Array.isArray(adjustments)) {
    const shiftedAdjustments = adjustments.map(shiftBudget);
    if (shiftedAdjustments.some((entry, i) => entry !== adjustments[i]))
      next = { ...next, yearAdjustments: shiftedAdjustments };
  }
  return next === params ? null : next;
}
