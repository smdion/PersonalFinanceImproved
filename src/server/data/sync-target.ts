import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import {
  resolveSyncTarget,
  type SyncBudgetTarget,
} from "@/lib/pure/budget/sync-target";

type BudgetProfileRow = typeof schema.budgetProfiles.$inferSelect;

/** The profile and column a budget app's sync reads and writes: the one
 *  read behind the preview, the push, the pull and the budget page's link. */
export async function getSyncBudgetTarget(
  db: DbOrTx,
  service: (typeof schema.apiConnections.$inferSelect)["service"],
): Promise<SyncBudgetTarget<BudgetProfileRow>> {
  const [link] = await db
    .select({
      linkedProfileId: schema.apiConnections.linkedProfileId,
      linkedColumnIndex: schema.apiConnections.linkedColumnIndex,
    })
    .from(schema.apiConnections)
    .where(eq(schema.apiConnections.service, service));
  const profiles = await db.select().from(schema.budgetProfiles);
  return resolveSyncTarget(link, profiles);
}
