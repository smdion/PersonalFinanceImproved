/** A connection's account mappings as an edit sends them back: the whole list.
 *  A stored entry this version can't read comes back too. Sent back as stored,
 *  it is kept as stored and named; changed, it is refused (only at entry). */
import { z } from "zod/v4";
import type { AccountMapping } from "@/lib/db/schema";
import { accountMappingSchema } from "@/lib/db/shapes/json-schemas";
import { readStoredShape, storedValueLog } from "@/lib/db/stored-shape";
import { mappingWithTypedIds } from "@/lib/pure/sync/account-mapping";
import { isRecord } from "@/lib/utils/is-record";
import { zId } from "@/lib/utils/zod-fields";

/** A saved mapping's ids stay in an integer column's range; a stored mapping
 *  is read with accountMappingSchema, which keeps what an older version wrote. */
export const accountMappingInputSchema = accountMappingSchema.extend({
  assetId: zId.optional(),
  loanId: zId.optional(),
  debtId: zId.optional(),
  performanceAccountId: zId.optional(),
});

export type AccountMappingInput = z.output<typeof accountMappingInputSchema>;

/** The keys the browser adds from a mapping's `localId` (mappingWithTypedIds). */
const TYPED_ID_KEYS = new Set([
  "assetId",
  "loanId",
  "loanMapType",
  "debtId",
  "performanceAccountId",
]);

/** The same JSON in any key order (PostgreSQL's jsonb orders keys its way). */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    isRecord(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
}

/** Whether `sent` is `stored` as the browser sends it back: the same JSON,
 *  less any typed id the browser added that the stored entry lacks. */
function sentBackAsStored(sent: unknown, stored: unknown): boolean {
  if (!isRecord(sent) || !isRecord(stored))
    return canonicalJson(sent) === canonicalJson(stored);
  const asStored = Object.entries(sent).filter(
    ([key]) => key in stored || !TYPED_ID_KEYS.has(key),
  );
  return canonicalJson(Object.fromEntries(asStored)) === canonicalJson(stored);
}

/** How a note names an entry: its `localName` when it has one. */
function entryName(entry: unknown): string {
  return isRecord(entry) && typeof entry.localName === "string"
    ? entry.localName
    : "A mapping";
}

export type SentAccountMappings = {
  /** The list to save, in the order sent: a kept entry as stored. */
  toSave: AccountMapping[];
  /** The entries this version reads, checked before the save. */
  readable: AccountMappingInput[];
  /** One note per kept entry, naming it. */
  keptNotes: string[];
  /** Sent entries this version can't read that no stored entry matches. */
  refused: RefusedMapping[];
};

/** A refused entry: named, with its issues. `newerValue` when every issue
 *  is a value outside a known set, which a newer Ledgr can hold. */
export type RefusedMapping = {
  name: string;
  error: z.ZodError;
  newerValue: boolean;
};

/** Sorts the list an edit sends against the stored list it replaces. */
export function sortSentAccountMappings(
  sent: readonly unknown[],
  stored: readonly AccountMapping[],
): SentAccountMappings {
  const log = storedValueLog("api_connections.account_mappings");
  const unreadable = stored.filter(
    (entry) => !readStoredShape(entry, accountMappingInputSchema, log).fits,
  );
  const result: SentAccountMappings = {
    toSave: [],
    readable: [],
    keptNotes: [],
    refused: [],
  };
  for (const entry of sent) {
    const read = accountMappingInputSchema.safeParse(entry);
    const kept = read.success
      ? undefined
      : unreadable.find((s) => sentBackAsStored(entry, s));
    if (read.success) {
      result.readable.push(read.data);
      result.toSave.push(mappingWithTypedIds(read.data));
    } else if (kept) {
      result.toSave.push(kept);
      result.keptNotes.push(
        `${entryName(kept)} is kept as stored: this version of Ledgr can't read its sync setting`,
      );
    } else
      result.refused.push({
        name: entryName(entry),
        error: read.error,
        newerValue: read.error.issues.every((i) => i.code === "invalid_value"),
      });
  }
  return result;
}
