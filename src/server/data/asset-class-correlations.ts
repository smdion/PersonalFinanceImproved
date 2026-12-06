/** The stored correlation between each pair of asset classes, as numbers. */
import * as schema from "@/lib/db/schema";
import { toNumber } from "@/lib/utils/numbers";
import type { Db } from "@/lib/db";

export async function listCorrelationPairs(db: Db) {
  // By id, so which of two conflicting rows is the newer never depends on storage order.
  const rows = await db
    .select()
    .from(schema.assetClassCorrelations)
    .orderBy(schema.assetClassCorrelations.id);
  return rows.map((c) => ({
    classAId: c.classAId,
    classBId: c.classBId,
    correlation: toNumber(c.correlation),
  }));
}
