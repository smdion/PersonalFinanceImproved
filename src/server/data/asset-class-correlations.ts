/** The stored correlation between each pair of asset classes, as numbers. */
import * as schema from "@/lib/db/schema";
import { toNumber } from "@/lib/utils/numbers";
import type { Db } from "@/lib/db";

export async function listCorrelationPairs(db: Db) {
  const rows = await db.select().from(schema.assetClassCorrelations);
  return rows.map((c) => ({
    classAId: c.classAId,
    classBId: c.classBId,
    correlation: toNumber(c.correlation),
  }));
}
