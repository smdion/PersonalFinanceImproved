/** Entry refuses a person id that names no one among the household's
 *  people, naming the id; a read never refuses (RULES review rule 4). */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";

/** The name of the person a save sends, or null for none. Refused when that
 *  person isn't among the people, unless it is the one the row already
 *  stores, sent back unchanged (no new data). `saved` names what isn't saved. */
export async function personForSave(
  db: DbOrTx,
  person: { sent: number | null | undefined; stored?: number | null },
  saved: string,
): Promise<string | null> {
  if (person.sent == null) return null;
  const [found] = await db
    .select({ name: schema.people.name })
    .from(schema.people)
    .where(eq(schema.people.id, person.sent));
  if (found) return found.name;
  if (person.sent === person.stored) return null;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `Person ${person.sent} isn't among the household's people, so ${saved} isn't saved. Choose one of the household's people.`,
  });
}
