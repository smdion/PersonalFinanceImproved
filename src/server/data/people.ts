import { and, asc, eq, ne, or } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";
import { lockForTransaction } from "@/server/data/lock-row";

/** Every person, ordered by id. Returns the thenable query builder, for `Promise.all`. */
export function getAllPeople(db: DbOrTx) {
  return db.select().from(schema.people).orderBy(asc(schema.people.id));
}

/** The primary person (getPrimaryPerson) only when someone is marked primary, else null. */
export async function getMarkedPrimaryPerson(db: DbOrTx) {
  const primary = getPrimaryPerson(await getAllPeople(db));
  return primary?.isPrimaryUser ? primary : null;
}

/** Taken first by a save that writes more than one person's row (marking a person primary,
 *  linking or unlinking a spouse), so such saves run one at a time and never lock rows crosswise. */
export function lockPeopleRows(tx: DbOrTx): Promise<void> {
  return lockForTransaction(tx, "people-rows");
}

/** A household has one primary person: a save that marks `personId` primary unmarks everyone
 *  else, in the save's transaction (after `lockPeopleRows`). */
export async function clearOtherPrimaryPeople(
  tx: DbOrTx,
  personId: number,
): Promise<void> {
  await tx
    .update(schema.people)
    .set({ isPrimaryUser: false })
    .where(
      and(
        eq(schema.people.isPrimaryUser, true),
        ne(schema.people.id, personId),
      ),
    );
}

/** Stores a person's spouse on the joint return (one pair per household: linking clears every
 *  other link, then each row names the other), or with null unlinks them and whoever named
 *  them. The caller checks both people exist and differ. */
export async function setSpouse(
  db: DbOrTx,
  personId: number,
  spouseId: number | null,
): Promise<void> {
  if (spouseId === null) {
    await db
      .update(schema.people)
      .set({ spousePersonId: null })
      .where(
        or(
          eq(schema.people.id, personId),
          eq(schema.people.spousePersonId, personId),
        ),
      );
    return;
  }
  // Every row, no WHERE on the link: a concurrent link's rows wait here and are cleared too.
  await db.update(schema.people).set({ spousePersonId: null });
  for (const [id, other] of [
    [personId, spouseId],
    [spouseId, personId],
  ] as const)
    await db
      .update(schema.people)
      .set({ spousePersonId: other })
      .where(eq(schema.people.id, id));
}
