/** A stored column index once column `removed` is gone, `remaining` left.
 *  A later column moves back one; the removed one keeps its index (the next
 *  column's now), kept inside the columns; an earlier one, or below 0, stays. */
export function shiftColumnAfterRemoval(
  column: number,
  removed: number,
  remaining: number,
): number {
  if (column < 0 || column < removed) return column;
  const shifted = column > removed ? column - 1 : column;
  return Math.min(shifted, remaining - 1);
}
