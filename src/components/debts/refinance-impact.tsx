"use client";

import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils/format";
import { sumBy } from "@/lib/utils/math";
import { isLoanOwed } from "@/lib/pure/debts/loan-dates";
import { HelpTip } from "@/components/ui/help-tip";
import type { LoanSummary, LoanHistoryEntry } from "./types";

function formatDuration(months: number): string {
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0) return `${rem} mo`;
  if (rem === 0) return `${years} yr`;
  return `${years} yr ${rem} mo`;
}

/** The active loan's refinance chain against staying on the chain's first loan to its full
 *  term (`loan.refinance`); `loans` holds every loan result, historical and active. */
export function RefinanceImpact({
  loan: active,
  loans,
  loanHistory,
}: {
  loan: LoanSummary;
  loans: LoanSummary[];
  loanHistory: LoanHistoryEntry[];
}) {
  const refinance = active.refinance;
  const chainLoans = (refinance?.chain ?? []).flatMap((id) =>
    loans.filter((l) => l.loanId === id),
  );
  const originalLoan = loans.find((l) => l.loanId === refinance?.chain[0]);
  if (!refinance || !originalLoan) return null;
  const { totalMonthsSaved, monthsSavedByRefi } = refinance;
  const monthsSavedByExtras = active.monthsAheadOfSchedule;

  // Old path: interest left on the original loan from its refinance through its full term
  const standardInterestToEndDate =
    originalLoan.totalInterestLife + originalLoan.totalInterestSaved;
  const fullTermInterest =
    originalLoan.fullTermStandardInterest ?? standardInterestToEndDate;
  const remainingOldInterest = fullTermInterest - standardInterestToEndDate;

  // New path: every later loan in the chain, the active one last
  const newPathTotalInterest = sumBy(
    chainLoans.slice(1),
    (l) => l.totalInterestLife,
  );

  // Net savings = old path remaining - new path total
  const netSavings = remainingOldInterest - newPathTotalInterest;

  return (
    <Card
      title={
        <>
          Refinance Impact
          <HelpTip text="Compares total interest across the full refinance chain (all intermediate and current loans) against what you would have paid staying on the original loan." />
        </>
      }
      className="mb-6"
    >
      <p className="text-faint mb-3 text-xs">
        Compares the full refinance chain (
        {chainLoans.map((l) => l.name).join(" → ")}) against staying on the
        original loan ({originalLoan.name}) through its full term.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-strong text-muted border-b-2 text-xs">
              <th className="py-2 pr-4 text-left font-medium">Loan</th>
              <th className="px-3 py-2 text-right font-medium">
                Interest Paid
              </th>
              <th className="px-3 py-2 text-right font-medium">
                Projected Remaining
              </th>
              <th className="px-3 py-2 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {chainLoans.map((loan) => {
              const hist = loanHistory.find((h) => h.loanId === loan.loanId);
              const isHistorical = !!hist?.refinancedInto;
              const remainingInterest = isHistorical
                ? 0
                : loan.totalInterestLife - loan.totalInterestPaid;
              return (
                <tr key={loan.loanId} className="border-subtle border-b">
                  <td className="py-2 pr-4">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 flex-shrink-0 rounded-full ${
                          isLoanOwed(loan)
                            ? "bg-green-500"
                            : "bg-surface-divider"
                        }`}
                      />
                      <span className="font-medium">{loan.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatCurrency(loan.totalInterestPaid)}
                  </td>
                  <td className="text-muted px-3 py-2 text-right">
                    {remainingInterest > 0
                      ? formatCurrency(remainingInterest)
                      : "\u2014"}
                  </td>
                  <td className="px-3 py-2 text-right text-xs">
                    {hist?.refinancedInto ? (
                      <span className="text-faint">
                        Refinanced &rarr; {hist.refinancedInto}
                      </span>
                    ) : isLoanOwed(loan) ? (
                      <span className="text-green-600">Active</span>
                    ) : (
                      <span className="text-faint">Paid off</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {/* Summary rows — from refinance date forward */}
            <tr className="border-strong border-t-2">
              <td className="text-muted py-2 pr-4 text-xs" colSpan={4}>
                From refinance date forward:
              </td>
            </tr>
            <tr className="text-muted">
              <td className="py-1.5 pr-4 text-xs">
                If kept {originalLoan.name} — remaining interest through full
                term
              </td>
              <td />
              <td className="px-3 py-1.5 text-right">
                {formatCurrency(remainingOldInterest)}
              </td>
              <td />
            </tr>
            <tr className="text-muted">
              <td className="py-1.5 pr-4 text-xs">
                Actual path — total interest across {chainLoans.length - 1}{" "}
                refinance{chainLoans.length - 1 !== 1 ? "s" : ""}
              </td>
              <td />
              <td className="px-3 py-1.5 text-right">
                {formatCurrency(newPathTotalInterest)}
              </td>
              <td />
            </tr>
            <tr
              className={`font-semibold ${netSavings > 0 ? "text-green-700" : "text-red-600"}`}
            >
              <td className="py-2 pr-4">
                {netSavings > 0
                  ? "Net Interest Saved by Refinancing"
                  : "Additional Interest from Refinancing"}
              </td>
              <td />
              <td className="px-3 py-2 text-right">
                {formatCurrency(Math.abs(netSavings))}
              </td>
              <td />
            </tr>
            {totalMonthsSaved > 0 && (
              <tr className="font-semibold text-green-700">
                <td className="py-2 pr-4">
                  Total Time Saved
                  <HelpTip
                    text={`${formatDuration(monthsSavedByRefi)} from refinancing + ${formatDuration(monthsSavedByExtras)} from extra payments vs. the original loan with no extras`}
                  />
                </td>
                <td />
                <td className="px-3 py-2 text-right">
                  {formatDuration(totalMonthsSaved)}
                </td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
