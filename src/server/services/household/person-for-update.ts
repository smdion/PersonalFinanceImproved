/** An update that sends a person id reads the id the row already stores,
 *  then checks the sent one with personForSave. One place for that read. */
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { personForSave } from "./person-for-save";

/** A table whose rows name one person: `ownerPersonId` or `personId`. */
type PersonRowTable =
  | typeof schema.portfolioAccounts
  | typeof schema.performanceAccounts
  | typeof schema.debts
  | typeof schema.jobs
  | typeof schema.retirementSalaryOverrides
  | typeof schema.retirementBudgetOverrides;

/** The name of the person an update of row `id` sends (null for none),
 *  refused when not among the people unless the row already stores them.
 *  A sent null or undefined reads nothing and returns null. */
export async function personForUpdate(
  db: DbOrTx,
  table: PersonRowTable,
  id: number,
  sent: number | null | undefined,
  saved: string,
): Promise<string | null> {
  if (sent == null) return null;
  const column =
    "ownerPersonId" in table ? table.ownerPersonId : table.personId;
  const [stored] = await db
    .select({ personId: column })
    .from(table)
    .where(eq(table.id, id));
  return personForSave(db, { sent, stored: stored?.personId }, saved);
}
