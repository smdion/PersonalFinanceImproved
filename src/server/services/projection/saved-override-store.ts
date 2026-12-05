/** The stored "Changes by year" and Brokerage sets: one row per kind, read
 *  as stored and written with the entries this version doesn't know kept. */
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { firstRow } from "@/lib/utils/first-row";
import type { Db, DbOrTx } from "@/lib/db";
import { lockForTransaction } from "@/server/data/lock-row";
import { personForSave } from "@/server/services/household/person-for-save";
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

/** The person ids a set names as owners: each Brokerage event's, or each
 *  year row's lump sums' (the engine reads only the id). */
function ownerIds(kind: SavedSetKind, set: unknown) {
  const named = NAMING_ENTRIES[kind](set).map(
    (entry) => entry.targetOwnerPersonId,
  );
  return named.filter((id): id is number => typeof id === "number");
}

const lumpSumsOf = (set: unknown) =>
  storedRows(set).flatMap((row) => storedRows(row.lumpSums));

/** Each kind's entries that name an owner, and what a refused save says it
 *  doesn't save. */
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

/** A save names owners by id: refused for one not among the people, unless
 *  the stored set already holds that id. */
async function refuseUnknownOwners(
  tx: DbOrTx,
  kind: SavedSetKind,
  saved: unknown,
  stored: unknown,
) {
  const held = new Set(ownerIds(kind, stored));
  for (const sent of new Set(ownerIds(kind, saved)))
    await personForSave(
      tx,
      { sent, stored: held.has(sent) ? sent : undefined },
      SAVED_TEXT[kind],
    );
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
    await refuseUnknownOwners(tx, kind, saved, stored);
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
