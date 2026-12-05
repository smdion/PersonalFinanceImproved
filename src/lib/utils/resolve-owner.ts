/** Who a stored owner id names, read against the household's people. */

/** A person among the people, no owner (a joint account), or an owner who
 *  isn't among the people (a database without foreign-key checks). */
export type ResolvedOwner =
  | { kind: "person"; id: number; name: string }
  | { kind: "joint" }
  | { kind: "gone"; id: number };

/** The owner `id` names in `peopleMap` (person id → name). */
export function resolveOwner(
  id: number | null | undefined,
  peopleMap: ReadonlyMap<number, string>,
): ResolvedOwner {
  if (id == null) return { kind: "joint" };
  const name = peopleMap.get(id);
  return name === undefined
    ? { kind: "gone", id }
    : { kind: "person", id, name };
}

/** The owner's name; null with no owner, or one who isn't among the people
 *  (`readablePerformanceRows` names that account). */
export function resolveOwnerName(
  ownerPersonId: number | null | undefined,
  peopleMap: ReadonlyMap<number, string>,
): string | null {
  const owner = resolveOwner(ownerPersonId, peopleMap);
  return owner.kind === "person" ? owner.name : null;
}
