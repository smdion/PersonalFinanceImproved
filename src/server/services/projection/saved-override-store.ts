/** The stored "Changes by year" and Brokerage sets: one row per kind, read
 *  as stored and written with the entries this version doesn't know kept. */
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { firstRow } from "@/lib/utils/first-row";
import type { Db, DbOrTx } from "@/lib/db";
import { lockForTransaction } from "@/server/data/lock-row";
import { personForSave } from "@/server/services/household/person-for-save";
import { performanceAccountForSave } from "@/server/services/household/performance-account-for-save";
import { storedRows, withStoredUnknownTypes } from "./saved-override-rows";

export type SavedSetKind = "accumulation" | "decumulation" | "brokerage";

/** One kind's saved set as stored; [] when none. */
export function storedSet(db: DbOrTx, kind: SavedSetKind) {
  return db
    .select({ overrides: schema.projectionOverrides.overrides })
    .from(schema.projectionOverrides)
    .where(eq(schema.projectionOverrides.overrideType, kind))
    .then((r) => r[0]?.overrides ?? []);
}

/** The ids a set names in `field`: each Brokerage event's, or each year
 *  row's lump sums' (the engine reads only the id). */
function namedIds(kind: SavedSetKind, set: unknown, field: TargetField) {
  const named = NAMING_ENTRIES[kind](set).map((entry) => entry[field]);
  return named.filter((id): id is number => typeof id === "number");
}

/** Each id field an entry names, and the check a save sends its ids
 *  through. */
const TARGET_CHECKS = [
  ["targetOwnerPersonId", personForSave],
  ["targetPerformanceAccountId", performanceAccountForSave],
] as const;
type TargetField = (typeof TARGET_CHECKS)[number][0];

const lumpSumsOf = (set: unknown) =>
  storedRows(set).flatMap((row) => storedRows(row.lumpSums));

/** Each kind's entries that name an owner or an account, and what a refused
 *  save says it doesn't save. */
const NAMING_ENTRIES: Record<
  SavedSetKind,
  (set: unknown) => Record<string, unknown>[]
> = {
  accumulation: lumpSumsOf,
  decumulation: lumpSumsOf,
  brokerage: storedRows,
};
const SAVED_TEXT: Record<SavedSetKind, string> = {
  accumulation: "this lump sum",
  decumulation: "this lump sum",
  brokerage: "this Brokerage change",
};

/** A save names owners and performance accounts by id: refused for one not
 *  among the household's, unless the stored set already holds that id. */
async function refuseUnknownTargets(
  tx: DbOrTx,
  kind: SavedSetKind,
  saved: unknown,
  stored: unknown,
) {
  for (const [field, forSave] of TARGET_CHECKS) {
    const held = new Set(namedIds(kind, stored, field));
    for (const sent of new Set(namedIds(kind, saved, field)))
      await forSave(
        tx,
        { sent, stored: held.has(sent) ? sent : undefined },
        SAVED_TEXT[kind],
      );
  }
}

/** Stores an editor's set as `user`, with the stored entries for account types
 *  this version doesn't know merged back (`withStoredUnknownTypes`), one kind at
 *  a time: the stored row (none when a clear leaves nothing) and the notes. */
export function storeSet(
  db: Db,
  user: string,
  kind: SavedSetKind,
  saved: Record<string, unknown>[],
  clearing = false,
) {
  return db.transaction(async (tx) => {
    // The row may not exist yet: a named lock, not the row's.
    await lockForTransaction(tx, `projection-overrides:${kind}`);
    const stored = await storedSet(tx, kind);
    await refuseUnknownTargets(tx, kind, saved, stored);
    const { rows, unknownTypeNotes } = withStoredUnknownTypes(
      kind,
      saved,
      stored,
    );
    if (clearing && rows.length === 0) {
      await tx
        .delete(schema.projectionOverrides)
        .where(eq(schema.projectionOverrides.overrideType, kind));
      return { row: undefined, unknownTypeNotes };
    }
    const row = await tx
      .insert(schema.projectionOverrides)
      .values({ overrideType: kind, overrides: rows, createdBy: user })
      .onConflictDoUpdate({
        target: schema.projectionOverrides.overrideType,
        set: { overrides: rows, updatedBy: user },
      })
      .returning()
      .then(firstRow);
    return { row, unknownTypeNotes };
  });
}
