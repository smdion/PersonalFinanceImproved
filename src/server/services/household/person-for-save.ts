/** Entry refuses an owner who isn't among the household's people, naming
 *  them; a read never refuses (RULES review rule 4). */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";

/** The name of the owner a save sends, or null for none. Refused when that
 *  owner isn't among the people, unless it is the owner the row already
 *  stores, sent back unchanged (no new data). `saved` names what isn't saved. */
export async function personForSave(
  db: DbOrTx,
  owner: { sent: number | null | undefined; stored?: number | null },
  saved: string,
): Promise<string | null> {
  if (owner.sent == null) return null;
  const [person] = await db
    .select({ name: schema.people.name })
    .from(schema.people)
    .where(eq(schema.people.id, owner.sent));
  if (person) return person.name;
  if (owner.sent === owner.stored) return null;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `Person ${owner.sent} isn't among the household's people, so ${saved} isn't saved. Choose an owner from the household's people.`,
  });
}
