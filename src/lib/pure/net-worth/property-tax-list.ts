/**
 * The property tax list: every stored row, and a year-end history figure for each year with no
 * stored row. A stored year wins over its history year, as the year-end rows read them.
 */

/** Stored rows and the history years no stored row covers, newest first. */
export function withHistoryYears<
  S extends { year: number },
  H extends { year: number },
>(stored: readonly S[], history: readonly H[]): (S | H)[] {
  const storedYears = new Set(stored.map((r) => r.year));
  return [...stored, ...history.filter((h) => !storedYears.has(h.year))].sort(
    (a, b) => b.year - a.year,
  );
}

/** A list row's key: a stored row by its id, a history row (no id) by its year. */
export function propertyTaxRowKey(row: {
  id: number | null;
  year: number;
}): string {
  return row.id === null ? `year-${row.year}` : `row-${row.id}`;
}
