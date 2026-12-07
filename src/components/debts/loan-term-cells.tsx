"use client";

import { formatDate, formatNumber } from "@/lib/utils/format";
import { isLoanOwed } from "@/lib/pure/debts/loan-dates";
import type { LoanSummary } from "./types";

/** A loan's payoff date and months left; once its Paid Off Date is reached, that date and
 *  "Paid off" (`isLoanOwed`). Each cell is a label over a value, in the caller's styles. */
export function LoanTermCells({
  loan,
  labelClass,
  valueClass,
}: {
  loan: Pick<LoanSummary, "payoffDate" | "paidOffDate" | "remainingMonths">;
  labelClass: string;
  valueClass: string;
}) {
  return (
    <>
      <div>
        <div className={labelClass}>
          {loan.paidOffDate ? "Paid Off" : "Payoff Date"}
        </div>
        <div className={valueClass}>
          {formatDate(loan.paidOffDate ?? loan.payoffDate, "short")}
        </div>
      </div>
      <div>
        <div className={labelClass}>Remaining</div>
        <div className={valueClass}>
          {isLoanOwed(loan)
            ? `${formatNumber(loan.remainingMonths)} months`
            : "Paid off"}
        </div>
      </div>
    </>
  );
}
