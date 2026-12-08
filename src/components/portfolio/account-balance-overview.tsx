"use client";

/** Multi-panel summary of the latest portfolio snapshot — balances grouped by
 *  account type, institution, person, tax bucket, plus a per-account bar chart. */

import { FULL_SHARE, HALF_CENT } from "@/lib/constants";
import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import {
  formatCurrency,
  formatPercent,
  accountDisplayName,
} from "@/lib/utils/format";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { COMPOSITION_BUCKET_LABELS } from "@/lib/config/display-labels";
import { accountColor } from "@/lib/utils/colors";
import { portfolioBreakdowns } from "@/lib/pure/net-worth/portfolio-breakdowns";
import { SummaryTable } from "./summary-table";
import { SettingsLink } from "@/components/ui/settings-link";
import { StoredDataNotes } from "@/components/ui/stored-data-notes";

export function AccountBalanceOverview() {
  const { data: latestSnap } =
    trpc.netWorth.portfolioSnapshots.getLatest.useQuery();
  const { data: perfAccounts } =
    trpc.performance.performanceAccounts.list.useQuery();
  const { data: people } = trpc.people.list.useQuery();
  // Hidden (no error) without the portfolio permission it needs.
  const { data: holdings } = trpc.investments.getHoldingsOverview.useQuery(
    undefined,
    { retry: false },
  );

  // Memoize all derived breakdowns from snapshot data. Hooks must be called
  // before any early return to preserve hook order.
  const overviewData = useMemo(() => {
    if (!latestSnap?.accounts || !perfAccounts || !people) return null;
    const peopleMap = new Map(people.map((p) => [p.id, p.name]));
    return portfolioBreakdowns(latestSnap.accounts, perfAccounts, peopleMap);
  }, [latestSnap, perfAccounts, people]);

  if (!overviewData) return null;

  const {
    portfolioTotal,
    accountTypeRows,
    institutionRows,
    personDetailRows,
    personRows,
    taxRows,
    activeAccounts,
    balanceByPerformanceId,
    maxBalance,
  } = overviewData;

  return (
    <Card className="mt-6">
      <div className="mb-4 flex items-baseline justify-between">
        <h3 className="text-secondary text-sm font-semibold">
          Account Balances
        </h3>
        <span className="text-primary text-sm font-bold">
          {formatCurrency(portfolioTotal)}
        </span>
      </div>

      <StoredDataNotes notes={overviewData.ownerNotes} />
      {/* Summary panels grid */}
      <div className="mb-6 grid grid-cols-2 gap-6 lg:grid-cols-4">
        <SummaryTable
          title="By Account Type"
          rows={accountTypeRows}
          total={portfolioTotal}
          showPercent
        />
        <SummaryTable
          title="By Institution"
          rows={institutionRows}
          total={portfolioTotal}
          showPercent
        />
        <SummaryTable
          title="Per Person"
          rows={personRows}
          total={portfolioTotal}
          showPercent
        />
        <SummaryTable
          title="Tax Bucket"
          rows={taxRows}
          total={portfolioTotal}
          showPercent
        />
      </div>

      {/* Row 2: Per-person detail + per-account bar chart side by side */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <div className="min-w-0 lg:col-span-1">
          <SummaryTable
            title="Per Person Detail"
            rows={personDetailRows}
            total={portfolioTotal}
            showPercent
          />
        </div>

        <div className="lg:col-span-3">
          <h4 className="text-muted mb-2 text-xs font-semibold tracking-wide uppercase">
            By Account
          </h4>
          <div className="space-y-2">
            {activeAccounts.map((pa) => {
              const balance = balanceByPerformanceId.get(pa.id) ?? 0;
              const pct = (balance / maxBalance) * 100;
              return (
                <div key={pa.id} className="flex items-center gap-3">
                  <div className="text-muted w-28 min-w-0 shrink truncate text-xs md:w-[260px]">
                    {accountDisplayName(pa)}
                  </div>
                  <div className="bg-surface-elevated h-4 flex-1 overflow-hidden rounded-full">
                    <div
                      className={`h-full rounded-full ${accountColor(pa.accountType)}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-secondary w-[70px] shrink-0 text-right text-xs font-medium md:w-[90px]">
                    {formatCurrency(balance)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {holdings && holdings.allocation.total > 0 && (
        <MixAndCost data={holdings} />
      )}
    </Card>
  );
}

/** Reported holdings by asset class, and what the funds cost a year. */
function MixAndCost({
  data,
}: {
  data: RouterOutputs["investments"]["getHoldingsOverview"];
}) {
  const { allocation, cost } = data;
  const rows = [
    ...allocation.rows
      .filter((r) => r.value > HALF_CENT)
      .map((r) => ({ label: r.name, amount: r.value })),
    ...allocation.unmapped.map((u) => ({
      label: COMPOSITION_BUCKET_LABELS[u.bucket],
      amount: u.value,
    })),
    ...(allocation.unknown > HALF_CENT
      ? [{ label: "Mix not known yet", amount: allocation.unknown }]
      : []),
  ];
  return (
    <div className="border-subtle mt-6 grid grid-cols-1 gap-6 border-t pt-4 lg:grid-cols-4">
      <div className="lg:col-span-2">
        <SummaryTable
          title="By Asset Class (holdings SimpleFIN reports)"
          rows={rows}
          total={allocation.total}
          showPercent
        />
      </div>
      <div className="lg:col-span-2">
        <h4 className="text-muted mb-2 text-xs font-semibold tracking-wide uppercase">
          What the Funds Cost
        </h4>
        {cost.expenseRatio === null ? (
          <p className="text-faint text-xs">
            No fund fees known yet — set up SEC fund facts in{" "}
            <SettingsLink tab="integrations" section="sec" />, or enter a
            fund&apos;s fee in its account below.
          </p>
        ) : (
          <div className="space-y-1 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-muted">Blended yearly fee</span>
              <span className="text-primary font-medium tabular-nums">
                {formatPercent(
                  cost.expenseRatio,
                  cost.expenseRatio < 0.001 ? 3 : 2,
                )}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-muted">About a year</span>
              <span className="text-primary font-medium tabular-nums">
                {formatCurrency(cost.yearlyCost)}
              </span>
            </div>
            {cost.coveredShare < FULL_SHARE && (
              <p className="text-caption text-faint">
                Fee known for {formatPercent(cost.coveredShare, 0)} of holdings
                — open an account below to enter the rest.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
