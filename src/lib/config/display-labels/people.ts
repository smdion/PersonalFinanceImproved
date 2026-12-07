// People labels: what Settings → People says about the household's people.

/** A stored household with more than one person marked primary: the one Ledgr
 *  reads (`readName`, listed first) and how a save keeps one. */
export function manyPrimaryPeopleNote(
  readName: string,
  otherNames: readonly string[],
): string {
  const names = [readName, ...otherNames];
  const listed = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${listed} are ${names.length === 2 ? "both" : "all"} marked Primary User. Ledgr uses ${readName}, the one listed first, as the primary person. To use someone else, edit them and save with Primary User checked: that clears it on everyone else.`;
}
