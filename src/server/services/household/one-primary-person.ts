/** A household has one primary person: entry refuses a second, naming the
 *  one marked; a read takes the lowest id (getPrimaryPerson). */
import { TRPCError } from "@trpc/server";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";
import { secondPrimaryPersonMessage } from "@/lib/config/display-labels";

/** Refuses marking `personId` (null: a new person) primary while someone else
 *  is. A person already marked saves as marked: no new data. */
export function refuseSecondPrimaryPerson(
  people: readonly { id: number; name: string; isPrimaryUser: boolean }[],
  personId: number | null,
): void {
  if (people.some((p) => p.id === personId && p.isPrimaryUser)) return;
  const primary = getPrimaryPerson(people);
  if (primary?.isPrimaryUser)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: secondPrimaryPersonMessage(primary.name),
    });
}
