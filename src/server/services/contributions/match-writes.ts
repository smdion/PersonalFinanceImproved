/** The one writer of employer match terms: every account and profile-entry
 *  write stores its rate through these (lib/pure/contributions/match-writes). */
import { TRPCError } from "@trpc/server";
import { asc, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import {
  cannotChangeEntry,
  mergeActiveFieldsIfPresent,
  type ActiveFieldsRead,
} from "@/server/services/contributions/active-field-writes";
import type { UnsetFields } from "@/lib/db/stored-active-fields";
import {
  MAX_MATCH_RATE,
  accountMatchColumns,
  entryWithMatchRate,
  matchRefused,
} from "@/lib/pure/contributions/match-writes";
import {
  PERCENT_MATCH,
  effectiveMatchType,
  percentFromRate,
} from "@/lib/utils/match-rate";

type Entry = Record<string, unknown>;
type Stored = string | number | null | undefined;

function assertMatchFits(...args: Parameters<typeof matchRefused>): void {
  if (matchRefused(...args))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `An employer match is 0% to ${MAX_MATCH_RATE * 100}%, to two decimals: enter 50 for 50%.`,
    });
}

/** An account write's match columns, refused when it raises the rate past
 *  the bound. `stored` is the row before (null on create). */
export function accountMatchWrite(
  type: string,
  incoming: { employerMatchValue?: Stored; employerMatchRate?: Stored },
  stored: {
    employerMatchType: string;
    employerMatchValue: Stored;
    employerMatchRate: Stored;
  } | null,
): ReturnType<typeof accountMatchColumns> {
  const columns = accountMatchColumns(type, incoming, stored);
  assertMatchFits(
    type === PERCENT_MATCH,
    { rate: columns.employerMatchRate, value: columns.employerMatchValue },
    {
      type: stored?.employerMatchType,
      rate: stored?.employerMatchRate,
      value: stored?.employerMatchValue,
    },
  );
  return columns;
}

/** A profile's entries after a write, each with its rate set by its
 *  account's type. `rateSent(id)`: the write sends that entry's rate. */
async function entriesWithMatchRates(
  db: DbOrTx,
  entries: Readonly<Record<string, Entry>>,
  before: Readonly<Record<string, Entry | undefined>>,
  rateSent: (id: string, entry: Entry) => boolean,
): Promise<Record<string, Entry>> {
  const ids = Object.keys(entries).map(Number).filter(Number.isInteger);
  const accounts =
    ids.length === 0
      ? []
      : await db
          .select({
            id: schema.contributionAccounts.id,
            type: schema.contributionAccounts.employerMatchType,
            value: schema.contributionAccounts.employerMatchValue,
          })
          .from(schema.contributionAccounts)
          .where(inArray(schema.contributionAccounts.id, ids));
  const byId = new Map(accounts.map((a) => [String(a.id), a]));
  const out: Record<string, Entry> = {};
  for (const [id, entry] of Object.entries(entries)) {
    const account = byId.get(id);
    const sent = rateSent(id, entry);
    const next = entryWithMatchRate(entry, account, sent, before[id]);
    assertMatchFits(
      // A borrowed value isn't the write's: only the entry's own terms are bounded.
      effectiveMatchType(next, account?.type) === PERCENT_MATCH &&
        (sent ||
          entry["employerMatchValue"] != null ||
          entry["employerMatchRate"] != null),
      { rate: next["employerMatchRate"], value: next["employerMatchValue"] },
      {
        type: effectiveMatchType(before[id] ?? {}, account?.type),
        rate: before[id]?.["employerMatchRate"],
        value: before[id]?.["employerMatchValue"],
      },
    );
    out[id] = next;
  }
  return out;
}

/** An entry's match terms: one unit, normalized together under one type. */
const MATCH_FIELDS = [
  "employerMatchType",
  "employerMatchValue",
  "employerMatchRate",
];

/** Whether the read left a match field out of entry `id`: its other terms
 *  would be normalized under a guessed type. */
function holdsUnreadMatch(read: ActiveFieldsRead, id: string): boolean {
  return read.unreadable.entries.some(
    (e) =>
      e.bucket === "contributionAccounts" &&
      e.id === id &&
      (e.fields ?? []).some((f) => MATCH_FIELDS.includes(f)),
  );
}

/** A patch of account `accountId`'s entry. Unsetting the value or its rate clears
 *  both (the entry then reads its account's). Match terms sent or unset leave out
 *  the match fields the read couldn't; none sent leave a held entry's terms as stored. */
export function matchTermsPatch(
  accountId: number,
  fields: Entry,
  unset: string[] | undefined,
) {
  const id = String(accountId);
  const sends = [...Object.keys(fields), ...(unset ?? [])].some((k) =>
    MATCH_FIELDS.includes(k),
  );
  const pair = ["employerMatchValue", "employerMatchRate"];
  return {
    unset: unset?.some((k) => pair.includes(k))
      ? [...new Set([...unset, ...pair])]
      : unset,
    keepOut: sends ? MATCH_FIELDS : [],
    prepare: async (
      entry: Entry,
      before: Entry | undefined,
      tx: DbOrTx,
      read: ActiveFieldsRead,
    ): Promise<Entry> => {
      if (!sends && holdsUnreadMatch(read, id)) return entry;
      const rateSent = () => "employerMatchRate" in fields;
      const next = await entriesWithMatchRates(
        tx,
        { [id]: entry },
        { [id]: before },
        rateSent,
      );
      return next[id]!;
    },
  };
}

const sameTerms = (a: Entry, b: Entry | undefined) =>
  MATCH_FIELDS.every((f) => String(a[f] ?? null) === String(b?.[f] ?? null));

type WholeWrite = { contributionAccounts?: Record<string, Entry> };

/** A whole write (create; update with `read`, the profile before): each entry's terms set by
 *  the one writer, a lone rate kept and bounded when changed. An entry holding a match field
 *  the read left out keeps its terms when resent as read, else that field goes (`unset`). */
export function activeFieldsWithMatchRates<T extends WholeWrite>(
  db: DbOrTx,
  fields: T,
): Promise<T>;
export function activeFieldsWithMatchRates<T extends WholeWrite>(
  db: DbOrTx,
  fields: T,
  read: ActiveFieldsRead,
): Promise<T & { unset?: UnsetFields }>;
export async function activeFieldsWithMatchRates<T extends WholeWrite>(
  db: DbOrTx,
  fields: T,
  read?: ActiveFieldsRead,
): Promise<T & { unset?: UnsetFields }> {
  if (!fields.contributionAccounts) return fields;
  const sent = fields.contributionAccounts;
  const before = read?.contributionAccounts ?? {};
  const held = Object.keys(sent).filter(
    (id) => read && holdsUnreadMatch(read, id),
  );
  const asRead = held.filter((id) => sameTerms(sent[id]!, before[id]));
  const normalized = await entriesWithMatchRates(
    db,
    Object.fromEntries(
      Object.entries(sent).filter(([id]) => !asRead.includes(id)),
    ),
    before,
    () => false,
  );
  const contributionAccounts = Object.fromEntries(
    Object.keys(sent).map((id) => [id, normalized[id] ?? sent[id]!]),
  );
  const unset: UnsetFields = held
    .filter((id) => !asRead.includes(id))
    .map((id) => ({
      bucket: "contributionAccounts",
      id,
      fields: MATCH_FIELDS,
    }));
  return { ...fields, contributionAccounts, ...(read && { unset }) };
}

/** After an account's type changes, entries taking their type from it
 *  follow (entryWithMatchRate under percent; else a lone rate gains its
 *  percent as the value). Nothing re-bakes; no own rate is removed. */
export async function refreshEntryRates(
  db: DbOrTx,
  accountId: number,
  before:
    | { employerMatchType: string; employerMatchValue: string | null }
    | undefined,
  after: { employerMatchType: string; employerMatchValue: string | null },
): Promise<void> {
  if (before?.employerMatchType === after.employerMatchType) return;
  const account = {
    type: after.employerMatchType,
    value: after.employerMatchValue,
  };
  const key = String(accountId);
  const profiles = await db
    .select({ id: schema.contributionProfiles.id })
    .from(schema.contributionProfiles)
    .orderBy(asc(schema.contributionProfiles.id)); // locks taken in id order
  for (const { id } of profiles) {
    // A profile deleted meanwhile has nothing to refresh.
    await mergeActiveFieldsIfPresent(db, id, (read) => {
      // Left as stored: a rate isn't derived from terms this version can't read.
      if (cannotChangeEntry(read, "contributionAccounts", key)) return null;
      const entry = read.contributionAccounts[key];
      if (!entry || Object.hasOwn(entry, "employerMatchType")) return null;
      const next = followAccountType(entry, account);
      if (
        next["employerMatchRate"] === entry["employerMatchRate"] &&
        next["employerMatchValue"] === entry["employerMatchValue"]
      )
        return null;
      return {
        contributionAccounts: { ...read.contributionAccounts, [key]: next },
        deductions: read.deductions,
      };
    });
  }
}

function followAccountType(
  entry: Entry,
  account: { type: string; value: string | null },
): Entry {
  if (account.type === PERCENT_MATCH)
    return entryWithMatchRate(entry, account, false, entry);
  const rate = entry["employerMatchRate"];
  return entry["employerMatchValue"] == null && rate != null
    ? { ...entry, employerMatchValue: percentFromRate(rate) }
    : entry;
}
