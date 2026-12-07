// People labels: what a save of a person says.

/** A save that would mark a second person primary; a household has one. */
export function secondPrimaryPersonMessage(primaryName: string): string {
  return `${primaryName} is already the primary person. Clear Primary User on ${primaryName} first, then save this person.`;
}
