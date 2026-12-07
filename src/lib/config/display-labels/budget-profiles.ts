// Budget profile labels: notes the budget page's profile list shows.

/** Said on the budget page while more than one budget profile is stored as
 *  active: names them all and the one Ledgr reads. */
export function budgetProfilesMarkedActiveNote(
  readName: string,
  otherNames: readonly string[],
): string {
  const names = [readName, ...otherNames].map((name) => `"${name}"`);
  const listed = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Budget profiles ${listed} are each marked active. Ledgr reads "${readName}", the one listed first. Make one profile active to clear this.`;
}
