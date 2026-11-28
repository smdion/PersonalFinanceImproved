/** The writer of every save, patch and edit of a Contribution Profile's stored fields: each
 *  runs in one transaction on the profile read under its row lock (`lockedRow`), sees only
 *  what this version reads, and writes back what the read left out (`withUnreadFields`). */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import type { z } from "zod/v4";
import { parseKeepingNewKeys } from "@/lib/db/stored-shape";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { lockedRow } from "@/server/data/lock-row";
import {
  readContributionActiveFields,
  withUnreadFields,
  type ContributionActiveFieldsRoot,
  type UnsetFields,
} from "@/lib/db/stored-active-fields";

type ProfileRow = typeof schema.contributionProfiles.$inferSelect;
type Bucket = keyof ContributionActiveFieldsRoot;
type Next = ContributionActiveFieldsRoot & { unset?: UnsetFields };
export type ActiveFieldsRead = ReturnType<typeof readContributionActiveFields>;

const NOUN: Record<Bucket, string> = {
  contributionAccounts: "contributions",
  deductions: "deductions",
};

/** Reads the profile under its lock and writes what `change` returns (null leaves the
 *  stored fields; it may throw to refuse), with `columns`. A root this version can't read
 *  is replaced only by a change that sets an entry. NOT_FOUND when the profile is gone. */
export async function mergeActiveFields(
  ...args: Parameters<typeof mergeActiveFieldsIfPresent>
): Promise<ProfileRow> {
  const row = await mergeActiveFieldsIfPresent(...args);
  if (!row)
    throw new TRPCError({ code: "NOT_FOUND", message: "Profile not found" });
  return row;
}

/** mergeActiveFields, undefined (nothing written) when the profile is gone. */
export function mergeActiveFieldsIfPresent(
  db: DbOrTx,
  profileId: number,
  change: (
    read: ActiveFieldsRead,
    tx: DbOrTx,
    row: ProfileRow,
  ) => Next | null | Promise<Next | null>,
  columns: { name?: string; description?: string | null } = {},
): Promise<ProfileRow | undefined> {
  return db.transaction(async (tx) => {
    const row = await lockedRow(tx, schema.contributionProfiles, profileId);
    if (!row) return undefined;
    const stored = row.contributionActiveFields;
    const read = readContributionActiveFields(stored, profileId);
    const next = await change(read, tx, row);
    const fields =
      next === null || (read.unreadable.root && !setsAnEntry(next))
        ? {}
        : {
            contributionActiveFields: withUnreadFields(stored, next, profileId),
          };
    if (Object.keys({ ...columns, ...fields }).length === 0) return row;
    const [updated] = await tx
      .update(schema.contributionProfiles)
      .set({ ...columns, ...fields })
      .where(eq(schema.contributionProfiles.id, profileId))
      .returning();
    return updated!;
  });
}

type Entry = Record<string, unknown>;
type Sub = Record<string, Entry>;

/** One entry of `bucket` patched through mergeActiveFields: `fields` set, `unset` removed (and
 *  `keepOut` not put back), `prepare` completes it, then it is validated; an entry left empty
 *  is removed. `check` sees the bucket before and after, and throws to refuse. */
export function patchActiveFieldEntry<T extends Entry>(
  db: DbOrTx,
  profileId: number,
  patch: {
    bucket: Bucket;
    entryId: number;
    fields: Entry;
    unset: string[] | undefined;
    keepOut?: readonly string[];
    entrySchema: z.ZodType<T>;
    errorLabel: string;
  },
  check?: (before: Sub, after: Sub, tx: DbOrTx) => Promise<void>,
  prepare?: (
    entry: Entry,
    before: Entry | undefined,
    tx: DbOrTx,
    read: ActiveFieldsRead,
  ) => Promise<Entry>,
): Promise<ProfileRow> {
  const { bucket, entryId, fields, unset } = patch;
  return mergeActiveFields(db, profileId, async (read, tx, row) => {
    refuseUnreadableBucket(read, bucket, row.name);
    const id = String(entryId);
    const old = read[bucket][id];
    const patched: Entry = { ...old };
    for (const key of unset ?? []) delete patched[key];
    Object.assign(patched, fields);
    const merged = prepare ? await prepare(patched, old, tx, read) : patched;
    const parsed = parseKeepingNewKeys(patch.entrySchema, merged);
    if (!parsed.success)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Invalid ${patch.errorLabel} after patch: ${parsed.issues[0]?.message}`,
      });
    // Only absence is stored: an empty entry means the same as none.
    const { [id]: _old, ...nextSub } = read[bucket];
    if (Object.keys(parsed.data).length > 0) nextSub[id] = parsed.data;
    await check?.(read[bucket], nextSub, tx);
    const next: Next = {
      contributionAccounts: read.contributionAccounts,
      deductions: read.deductions,
      unset: [
        { bucket, id, fields: [...(unset ?? []), ...(patch.keepOut ?? [])] },
      ],
    };
    next[bucket] = nextSub;
    return next;
  });
}

function setsAnEntry(next: ContributionActiveFieldsRoot): boolean {
  return Object.values(next).some((b) => Object.keys(b).length > 0);
}

/** True when `read` can't change an entry of `bucket` and keep the rest: the root or the
 *  bucket isn't an object, or the entry holds a field this version can't read. */
export function cannotChangeEntry(
  read: ActiveFieldsRead,
  bucket: Bucket,
  id: string,
): boolean {
  const { root, buckets, entries } = read.unreadable;
  return (
    root ||
    buckets.includes(bucket) ||
    entries.some((e) => e.bucket === bucket && e.id === id)
  );
}

/** BAD_REQUEST when the root or `bucket` isn't an object: a change to one entry in it
 *  can't keep the rest. An entry is set again over what the read left out of it. */
export function refuseUnreadableBucket(
  read: ActiveFieldsRead,
  bucket: Bucket,
  profileName: string,
): void {
  const { root, buckets } = read.unreadable;
  if (root || buckets.includes(bucket))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `The saved ${root ? "contributions and deductions" : NOUN[bucket]} in Contribution Profile "${profileName}" can't be read by this version of Ledgr, so they can't be changed. Update Ledgr, or set them in a new Contribution Profile.`,
    });
}
