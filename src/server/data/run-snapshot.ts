/** The portfolio snapshot a projection runs on. */
import type { Db } from "@/lib/db";
import { getLatestSnapshot } from "@/server/data/snapshots";

/** The snapshot asked for, or the latest when that id names no snapshot
 *  (`askedIdGone`, which the run notes); null with no snapshot at all. */
export async function getRunSnapshot(db: Db, snapshotId: number | undefined) {
  const asked = await getLatestSnapshot(db, snapshotId);
  if (asked || snapshotId == null)
    return asked && { ...asked, askedIdGone: false };
  const latest = await getLatestSnapshot(db);
  return latest && { ...latest, askedIdGone: true };
}
