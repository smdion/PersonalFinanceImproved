// People labels: what Settings → People says about the household's people.

import { remedyText, type CanTake, type Remedy } from "./remedy";

/** Picking the primary person: a person save (`people.update`, admin only). */
const PICK_PRIMARY_PERSON: Remedy = {
  gate: "admin",
  how: "To use someone else, edit them and save with Primary User checked: that clears it on everyone else.",
  what: "pick another",
};

/** A stored household with more than one person marked primary: the one Ledgr
 *  reads (`readName`, listed first), and how a save keeps one. */
export function manyPrimaryPeopleNote(
  readName: string,
  otherNames: readonly string[],
  canTake: CanTake,
): string {
  const names = [readName, ...otherNames];
  const listed = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${listed} are ${names.length === 2 ? "both" : "all"} marked Primary User. Ledgr uses ${readName}, the one listed first, as the primary person. ${remedyText(PICK_PRIMARY_PERSON, canTake)}`;
}

/** Beside Primary User in the form of a person stored as primary whom Ledgr doesn't use
 *  (the box starts unchecked). */
export function unusedPrimaryMarkHint(readName: string): string {
  return `Also marked Primary User, but Ledgr uses ${readName}. Check Primary User to use this person instead. Saving with it unchecked clears the extra mark.`;
}
