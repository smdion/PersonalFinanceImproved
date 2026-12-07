"use client";

/** Consolidated liabilities page showing mortgage details, amortization schedule, and other outstanding debts. */

import { FocusTarget } from "@/components/ui/focus-target";
import { useState } from "react";
import { Skeleton, SkeletonChart } from "@/components/ui/skeleton";
import { QueryBoundary, queryPending } from "@/components/ui/query-boundary";
import { trpc } from "@/lib/trpc";
import { Card, Metric } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { MortgageSettings } from "@/components/debts/mortgage-settings";
import { formatCurrency, maskAmountsInText } from "@/lib/utils/format";
import { budgetApiServiceLabel } from "@/lib/config/display-labels";
import { DebtsCard } from "@/components/debts/debts-card";
import { ActiveLoanCard } from "@/components/debts/active-loan-card";
import { HistoricalLoans } from "@/components/debts/historical-loans";
import { RefinanceCalculator } from "@/components/debts/refinance-calculator";
import { RefinanceHistory } from "@/components/debts/refinance-history";
import { RefinanceImpact } from "@/components/debts/refinance-impact";
import { WhatIfSection } from "@/components/debts/what-if-section";
import { SyncBadge } from "@/components/net-worth/sync-badge";

function NoActiveLoanCard({ hasHistory }: { hasHistory: boolean }) {
  return (
    <Card title="Mortgage">
      <p className="text-faint text-sm">
        {hasHistory
          ? "No active mortgage loan."
          : "No mortgage loans configured."}{" "}
        Add one below to track amortization, equity, and payoff scenarios.
      </p>
      <MortgageSettings />
    </Card>
  );
}

export function LiabilitiesContent() {
  const [showSchedule, setShowSchedule] = useState<number | null>(null);
  const [showHistSchedule, setShowHistSchedule] = useState<number | null>(null);
  const [showManageLoans, setShowManageLoans] = useState(false);
  const summary = trpc.mortgage.computeActiveSummary.useQuery();
  const { data } = summary;
  const { data: other } = trpc.debts.computeSummary.useQuery();
  const { data: syncStatus } = trpc.sync.getSyncStatus.useQuery();
  const serviceLabel = budgetApiServiceLabel(syncStatus?.service);
  const { data: linkableLoans } = trpc.simplefin.listLinkableLoans.useQuery();

  if (queryPending(summary)) {
    return (
      <QueryBoundary
        query={summary}
        what="liability data"
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-8 w-1/3" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <SkeletonChart key={i} height={112} />
              ))}
            </div>
            <SkeletonChart height={256} />
          </div>
        }
      />
    );
  }

  const result = data?.result;
  const hasLoans = (result?.loans.length ?? 0) > 0;
  const totalMortgage =
    result?.loans.reduce((s, l) => s + l.currentBalance, 0) ?? 0;
  const hasApiBalance =
    result?.loans.some((l) => l.apiBalance != null) ?? false;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Liabilities"
        subtitle="Mortgage detail, amortization, and other debts"
      >
        {result && (
          <button
            onClick={() => setShowManageLoans(!showManageLoans)}
            className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
              showManageLoans
                ? "bg-surface-primary hover:bg-surface-primary text-white"
                : "bg-surface-elevated text-secondary hover:bg-surface-strong"
            }`}
          >
            {showManageLoans ? "Hide Loan Setup" : "Manage Loans"}
          </button>
        )}
      </PageHeader>

      {/* Summary Cards — when there's a mortgage or any other debt */}
      {(hasLoans || (other?.total ?? 0) > 0) && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card
            title={
              <>
                Total Liabilities{" "}
                {hasApiBalance && (
                  <SyncBadge source={syncStatus?.service ?? ""} />
                )}
              </>
            }
          >
            <Metric
              value={formatCurrency(totalMortgage + (other?.total ?? 0))}
            />
          </Card>
          <Card title="Mortgage Balance">
            <Metric
              value={formatCurrency(totalMortgage)}
              label={
                result?.loans.length === 1
                  ? result.loans[0]!.name
                  : `${result?.loans.length ?? 0} loans`
              }
            />
          </Card>
          <Card title="Other Liabilities">
            <Metric
              value={formatCurrency(other?.total ?? 0)}
              label={
                (other?.total ?? 0) > 0
                  ? "Debts, cards and other debt"
                  : "No other debts"
              }
            />
          </Card>
        </div>
      )}

      {/* API balance comparison */}
      {result?.loans
        .filter((l) => l.apiBalance != null && l.calculatedBalance != null)
        .map((loan) => (
          <div
            key={loan.name}
            className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800"
          >
            <strong>{loan.name}</strong>:{" "}
            {linkableLoans?.find((l) => l.id === loan.loanId)?.fedBySimplefin
              ? "SimpleFIN"
              : serviceLabel}{" "}
            balance {formatCurrency(loan.apiBalance!)} vs. Calculated{" "}
            {formatCurrency(loan.calculatedBalance!)} — Difference:{" "}
            {formatCurrency(
              Math.abs(loan.apiBalance! - loan.calculatedBalance!),
            )}
          </div>
        ))}

      {/* Loan management (collapsible) */}
      {showManageLoans && (
        <div>
          <MortgageSettings />
        </div>
      )}

      {!result || !hasLoans ? (
        <NoActiveLoanCard hasHistory={!!result?.historicalLoans.length} />
      ) : (
        <>
          {/* Active loan cards */}
          <FocusTarget topic="mortgage" className="space-y-6">
            {result.loans.map((loan, index) => (
              <ActiveLoanCard
                key={loan.name}
                loan={loan}
                showSchedule={showSchedule === index}
                onToggleSchedule={() =>
                  setShowSchedule(showSchedule === index ? null : index)
                }
              />
            ))}
          </FocusTarget>

          {/* What-if scenarios */}
          <WhatIfSection
            whatIfResults={result.whatIfResults}
            whatIfScenarios={data!.whatIfScenarios}
          />

          {/* Refinance Impact Comparison */}
          {result.historicalLoans.length > 0 && result.loans.length > 0 && (
            <RefinanceImpact
              historicalLoans={result.historicalLoans}
              activeLoans={result.loans}
              loanHistory={result.loanHistory}
              totalMonthsSaved={result.totalMonthsSaved}
              monthsSavedByRefi={result.monthsSavedByRefi}
              monthsSavedByExtras={result.monthsSavedByExtras}
            />
          )}

          {/* Refinance Calculator */}
          {result.loans.length > 0 && (
            <RefinanceCalculator currentLoan={result.loans[0]!} />
          )}

          {/* Loan refinance chain */}
          {result.loanHistory.length > 1 && (
            <RefinanceHistory loanHistory={result.loanHistory} />
          )}
        </>
      )}

      {/* Historical loans: shown with or without an active loan */}
      {result && result.historicalLoans.length > 0 && (
        <HistoricalLoans
          historicalLoans={result.historicalLoans}
          loanHistory={result.loanHistory}
          showHistSchedule={showHistSchedule}
          onToggleHistSchedule={setShowHistSchedule}
        />
      )}

      {result && result.warnings.length > 0 && (
        <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3">
          {result.warnings.map((w) => (
            <p key={w} className="text-sm text-yellow-800">
              {maskAmountsInText(w)}
            </p>
          ))}
        </div>
      )}

      <FocusTarget topic="debts">
        <DebtsCard />
      </FocusTarget>
    </div>
  );
}
