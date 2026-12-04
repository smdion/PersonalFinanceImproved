/**
 * Budget lines that end: a line linked to a loan (or the loan refinancing it) stops the year after
 * its payoff, on its own schedule; only principal and interest leave (escrow outlives the loan).
 * Spending typed in for a phase has no lines, so nothing ends in it.
 */
import * as schema from "@/lib/db/schema";
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import type { ExpenseEnding } from "@/lib/pure/engine/types";
import { computeBudgetAnnualTotal } from "@/lib/pure/budget/annual-total";
import { buildMortgageInputs } from "@/lib/pure/debts/mortgage-balance";
import { toNumber } from "@/lib/utils/numbers";
import { calendarYear } from "@/lib/utils/date";
import type { Db } from "@/lib/db";

type Loan = typeof schema.mortgageLoans.$inferSelect;
type Item = typeof schema.budgetItems.$inferSelect;
type Profile = typeof schema.budgetProfiles.$inferSelect;
type Phase = {
  /** The phase's budget profile; none when no profile resolves. */
  profile: Pick<Profile, "id" | "columnLabels" | "columnMonths"> | undefined;
  column: number;
  /** The phase's whole budget, a year. */
  annual: number;
  /** Spending was typed in: no lines to end. */
  typed: boolean;
};

/** The loan a link now means: follows refinances to the current one. */
export function currentLoan(loans: readonly Loan[], id: number): Loan | null {
  let loan = loans.find((l) => l.id === id) ?? null;
  for (let hops = 0; loan && hops < loans.length; hops++) {
    const next = loans.find((l) => l.refinancedFromId === loan!.id);
    if (!next) break;
    loan = next;
  }
  return loan;
}

export async function loadExpenseEndings(
  db: Db,
  args: {
    items: readonly Item[];
    accumulation: Phase;
    decumulation: Phase;
    asOfDate: Date;
  },
): Promise<ExpenseEnding[]> {
  const { items, accumulation, decumulation, asOfDate } = args;
  const linked = items.filter((i) => i.mortgageLoanId !== null);
  if (linked.length === 0) return [];
  const [loans, extraPayments] = await Promise.all([
    db.select().from(schema.mortgageLoans),
    db.select().from(schema.mortgageExtraPayments),
  ]);
  const { loanInputs, extras } = buildMortgageInputs(loans, extraPayments);
  const schedules = calculateMortgage({
    loans: loanInputs,
    extraPayments: extras,
    whatIfScenarios: [],
    asOfDate,
  }).loans;

  const shareOf = (loan: Loan, phase: Phase) => {
    const item = linked.find(
      (i) =>
        i.profileId === phase.profile?.id &&
        i.mortgageLoanId !== null &&
        currentLoan(loans, i.mortgageLoanId)?.id === loan.id,
    );
    if (!item || phase.typed || phase.annual <= 0) return 0;
    const line = computeBudgetAnnualTotal(
      [{ amounts: item.amounts as number[] }],
      phase.column,
      phase.profile,
    );
    const payment = toNumber(loan.principalAndInterest) * 12;
    return Math.min(1, Math.min(line, payment) / phase.annual);
  };

  const current = new Map(
    linked.flatMap((i) => {
      const loan = currentLoan(loans, i.mortgageLoanId!);
      return loan ? [[loan.id, loan] as const] : [];
    }),
  );
  return [...current.values()].flatMap((loan) => {
    const payoff =
      loan.paidOffDate ??
      schedules.find((s) => s.loanId === loan.id)?.payoffDate;
    if (!payoff) return [];
    return [
      {
        // A stored day's year is its text; a schedule's payoff is a UTC-day Date.
        year:
          (typeof payoff === "string"
            ? calendarYear(payoff)
            : payoff.getUTCFullYear()) + 1,
        accumulation: shareOf(loan, accumulation),
        decumulation: shareOf(loan, decumulation),
      },
    ];
  });
}
