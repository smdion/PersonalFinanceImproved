/**
 * The property tax list: every stored row, and a year-end history figure for each year with no
 * stored row. A stored year wins over its history year, as the year-end rows read them.
 */
import { calendarYear } from "@/lib/utils/date";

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

/** A list row's year, with its loan's name once the household has more than one loan. A year before
 *  the loan's first payment (a history year saved under today's loan) names none. */
export function propertyTaxYearLabel(
  row: { loanId: number | null; year: number },
  loans:
    | readonly { id: number; name: string; firstPaymentDate: string }[]
    | undefined,
): string {
  const loan =
    loans && loans.length > 1
      ? loans.find((l) => l.id === row.loanId)
      : undefined;
  return loan && row.year >= calendarYear(loan.firstPaymentDate)
    ? `${row.year} · ${loan.name}`
    : String(row.year);
}
