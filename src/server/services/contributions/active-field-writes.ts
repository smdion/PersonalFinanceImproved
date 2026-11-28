/** A writer of a Contribution Profile's stored active fields: each change runs in one
 *  transaction on the profile read under its row lock (`lockedRow`), sees only what this
 *  version reads, and is written back with what the read left out (`withUnreadFields`). */
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { lockedRow } from "@/server/data/lock-row";
import {
  readContributionActiveFields,
  withUnreadFields,
  type ContributionActiveFieldsRoot,
} from "@/lib/db/stored-active-fields";

type Bucket = keyof ContributionActiveFieldsRoot;
export type ActiveFieldsRead = ReturnType<typeof readContributionActiveFields>;

/** Reads the profile under its lock and writes what `change` returns (null leaves the
 *  stored fields; it may throw to refuse). A root this version can't read is replaced
 *  only by a change that sets an entry. Nothing is written when the profile is gone. */
export function mergeActiveFieldsIfPresent(
  db: DbOrTx,
  profileId: number,
  change: (
    read: ActiveFieldsRead,
    tx: DbOrTx,
  ) =>
    | ContributionActiveFieldsRoot
    | null
    | Promise<ContributionActiveFieldsRoot | null>,
): Promise<void> {
  return db.transaction(async (tx) => {
    const row = await lockedRow(tx, schema.contributionProfiles, profileId);
    if (!row) return;
    const stored = row.contributionActiveFields;
    const read = readContributionActiveFields(stored, profileId);
    const next = await change(read, tx);
    if (next === null || (read.unreadable.root && !setsAnEntry(next))) return;
    await tx
      .update(schema.contributionProfiles)
      .set({
        contributionActiveFields: withUnreadFields(stored, next, profileId),
      })
      .where(eq(schema.contributionProfiles.id, profileId));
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
