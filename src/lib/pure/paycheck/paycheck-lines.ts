/**
 * Stored paycheck rows → the lines the paycheck calculator reads. The one
 * mapping the Paycheck summary, the extra-paycheck routing and the
 * Projection's ended-job pay use, so a line's tax treatment can't differ.
 */
import type {
  DeductionLine,
  EarningLine,
} from "@/lib/pure/paycheck/paycheck.types";
import { sumBy } from "@/lib/utils/math";

/** A deduction row (flags) with its resolved per-check amount. */
export function deductionLine(
  row: { deductionName: string; isPretax: boolean; ficaExempt: boolean },
  amount: number,
): DeductionLine {
  return {
    name: row.deductionName,
    amount,
    taxTreatment: row.isPretax ? "pre_tax" : "after_tax",
    ficaExempt: row.ficaExempt,
  };
}

/**
 * A job's other-pay rows with their per-check amounts from the Salary
 * Profile entry (`otherEarnings`, by row id). A row the profile gives no
 * amount (or $0) adds nothing and is left out.
 */
export function earningLines(
  rows: readonly {
    id: number;
    earningName: string;
    isCash: boolean;
    federalTaxable: boolean;
    ficaTaxable: boolean;
  }[],
  amounts: Readonly<Record<string, number>> | undefined,
): EarningLine[] {
  return rows.flatMap((r) => {
    const amount = amounts?.[String(r.id)] ?? 0;
    return amount > 0
      ? [
          {
            name: r.earningName,
            amount,
            isCash: r.isCash,
            federalTaxable: r.federalTaxable,
            ficaTaxable: r.ficaTaxable,
          },
        ]
      : [];
  });
}

/** One job's other-pay lines: its rows among `rows`, amounts from its Salary Profile entry. */
export function jobEarningLines(
  rows: readonly (Parameters<typeof earningLines>[0][number] & {
    jobId: number;
  })[],
  jobId: number,
  entry: { otherEarnings?: Readonly<Record<string, number>> } | undefined,
): EarningLine[] {
  return earningLines(
    rows.filter((row) => row.jobId === jobId),
    entry?.otherEarnings,
  );
}

/** Other pay over `checks` checks, by its own flags: cash, imputed (non-cash) and federal
 *  taxable. Paycheck's year earnings and an ended job's pay read it. */
export function yearOtherPay(lines: readonly EarningLine[], checks: number) {
  const perYear = (pick: (e: EarningLine) => boolean) =>
    sumBy(lines.filter(pick), (e) => e.amount) * checks;
  return {
    otherCashPay: perYear((e) => e.isCash),
    imputedIncome: perYear((e) => !e.isCash),
    otherFederalTaxable: perYear((e) => e.federalTaxable),
  };
}
