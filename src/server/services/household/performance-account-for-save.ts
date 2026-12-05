/** Entry refuses a performance account id that names none of the household's
 *  performance accounts, naming the id; a read never refuses (RULES review
 *  rule 4). */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";

/** Refused when the performance account a save sends isn't among the
 *  household's, unless it is the one the row already stores, sent back
 *  unchanged (no new data). `saved` names what isn't saved. */
export async function performanceAccountForSave(
  db: DbOrTx,
  account: { sent: number | null | undefined; stored?: number | null },
  saved: string,
): Promise<void> {
  if (account.sent == null || account.sent === account.stored) return;
  const [found] = await db
    .select({ id: schema.performanceAccounts.id })
    .from(schema.performanceAccounts)
    .where(eq(schema.performanceAccounts.id, account.sent));
  if (found) return;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `Performance account ${account.sent} isn't among the household's accounts, so ${saved} isn't saved. Choose one of the household's accounts.`,
  });
}
