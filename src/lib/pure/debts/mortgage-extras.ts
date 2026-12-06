import type {
  MortgageExtraPayment,
  MortgageLoanResult,
} from "./mortgage.types";

export function isSameMonth(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth()
  );
}

/** A note naming a loan's extra payments that fall in a month with no payment (before its
 *  first payment, or after it ended or was paid off): its schedule leaves them out. */
export function droppedExtrasWarnings(
  extraPayments: MortgageExtraPayment[],
  results: Pick<
    MortgageLoanResult,
    "loanId" | "name" | "amortizationSchedule"
  >[],
): string[] {
  return results.flatMap(({ loanId, name, amortizationSchedule }) => {
    const dropped = extraPayments.filter(
      (ep) =>
        ep.loanId === loanId &&
        ep.amount > 0 &&
        !amortizationSchedule.some((e) => isSameMonth(e.date, ep.date)),
    );
    if (dropped.length === 0) return [];
    const one = dropped.length === 1;
    const count = `${dropped.length} extra payment${one ? "" : "s"}`;
    return [
      `${name}: ${count} ${one ? "falls" : "fall"} in months with no payment on this loan (before its first payment, or after it ended or was paid off), so ${one ? "it is" : "they are"} not counted.`,
    ];
  });
}
