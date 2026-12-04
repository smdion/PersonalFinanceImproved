"use client";

import { SIMULATION_NOT_CONFIGURED_MESSAGE } from "@/lib/pure/simulation/monte-carlo";
import { strategySummary } from "@/lib/pure/retirement/strategy-summary";
import { flatDeflator, toTodaysDollars } from "@/lib/pure/simulation/dollars";
import type { DollarBasis } from "@/lib/config/enum-values";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { StrategyGuideButton } from "@/components/retirement/strategy-guide-panel";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { formatCurrency, formatSuccessPercent } from "@/lib/utils/format";
import { STRATEGY_COMPARISON_COLORS } from "@/lib/utils/colors";
import { simulationRateTone } from "@/lib/config/simulation-tones";
import {
  strategyChartRows,
  type ChartMetric,
} from "./withdrawal-comparison.model";
import { StrategyComparisonChart } from "./withdrawal-comparison-chart";
import { EngineWarnings } from "./engine-warnings";
import { StrategyAnalyzer } from "./strategy-analyzer";

const RATE_TONE_CLASS = {
  green: "text-green-400",
  amber: "text-yellow-400",
  red: "text-red-400",
} as const;

/** A comparison that ran: its strategies, the preset and the setup notes. */
type StrategyComparison = Extract<
  RouterOutputs["projection"]["computeStrategyComparison"],
  { retirementAge: number }
>;

type AnalyzerInput = {
  contributionProfileId?: number;
  accumulationBudgetProfileId?: number;
  accumulationBudgetColumn?: number;
  accumulationExpenseOverride?: number;
  decumulationBudgetProfileId?: number;
  decumulationBudgetColumn?: number;
  decumulationExpenseOverride?: number;
  snapshotId?: number;
};

type Props = {
  comparison: StrategyComparison;
  dollarMode: DollarBasis;
  onDollarModeChange: (mode: DollarBasis) => void;
  inflationRate: number;
  analyzerInput?: AnalyzerInput;
};

export function WithdrawalComparisonCard({
  comparison,
  dollarMode,
  onDollarModeChange,
  inflationRate,
  analyzerInput,
}: Props) {
  const { strategies, activeStrategy, presetLabel, notConfigured, notes } =
    comparison;
  const [chartMetric, setChartMetric] =
    useState<ChartMetric>("retirementBalance");
  const [analyzerEnabled, setAnalyzerEnabled] = useState(false);

  // Analyzer query — only runs when user opts in
  const analyzerQuery = trpc.projection.computeStrategyAnalysis.useQuery(
    analyzerInput ?? {},
    { enabled: analyzerEnabled && !!analyzerInput },
  );

  if (strategies.length === 0) return null;

  const deflator = flatDeflator(new Date().getFullYear(), inflationRate);
  const deflate = (value: number, year: number) =>
    dollarMode === "nominal" ? value : toTodaysDollars(value, year, deflator);

  const chartData = strategyChartRows(strategies, chartMetric, deflate);

  return (
    <Card
      title="Withdrawal Strategy Comparison"
      subtitle={`Comparing ${strategies.length} strategies from ${strategies[0]?.yearByYear[0]?.year ?? "retirement"} · ${notConfigured ? SIMULATION_NOT_CONFIGURED_MESSAGE[notConfigured] : "Success % via simulation"}`}
      className="mb-6"
      isCollapsible
      isDefaultOpen={true}
      headerRight={
        <div className="flex items-center gap-2">
          <div className="bg-surface-primary/60 inline-flex rounded-md border p-0.5">
            <button
              type="button"
              onClick={() => onDollarModeChange("real")}
              className={`text-caption rounded px-2 py-0.5 font-medium transition-colors ${
                dollarMode === "real"
                  ? "bg-surface-primary text-primary border shadow-sm"
                  : "text-muted hover:text-secondary"
              }`}
            >
              Today&apos;s $
            </button>
            <button
              type="button"
              onClick={() => onDollarModeChange("nominal")}
              className={`text-caption rounded px-2 py-0.5 font-medium transition-colors ${
                dollarMode === "nominal"
                  ? "bg-surface-primary text-primary border shadow-sm"
                  : "text-muted hover:text-secondary"
              }`}
            >
              Future $
            </button>
          </div>
          <StrategyGuideButton />
        </div>
      }
    >
      {presetLabel && (
        <p className="text-caption text-faint mb-1">
          Success and stability use the {presetLabel} preset&apos;s returns,
          volatility and glide path — the preset chosen for the Simulation.
        </p>
      )}
      <EngineWarnings warnings={notes} />
      {/* Table */}
      {
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-faint border-b">
                <th className="py-1.5 pr-2 text-left font-medium">Strategy</th>
                <th className="px-2 py-1.5 text-right font-medium">
                  Falls Short
                </th>
                <th className="px-2 py-1.5 text-right font-medium">
                  <span title="Every retirement year funded through the end of the projection (200 simulations)">
                    Success
                  </span>
                </th>
                <th className="px-2 py-1.5 text-right font-medium">
                  <span title="% of scenarios where spending never drops below 75% of the strategy's own baseline: its year-by-year target, or, for a strategy without raises, its first drawing year's withdrawal (inflation-adjusted). Measures self-consistency.">
                    Stab. (Strat)
                  </span>
                </th>
                <th className="px-2 py-1.5 text-right font-medium">
                  <span title="% of scenarios where spending never drops below 75% of your stated Retirement budget (inflation-adjusted). Measures whether your actual needs are met.">
                    Stab. (Budget)
                  </span>
                </th>
                <th className="px-2 py-1.5 text-right font-medium">
                  <span title="What you spend in the first retirement year, Social Security included">
                    Spend yr 1
                  </span>
                </th>
                <th className="px-2 py-1.5 text-right font-medium">
                  <span title="What you spend on average a year, Social Security included">
                    Spend avg
                  </span>
                </th>
                <th className="px-2 py-1.5 text-right font-medium">
                  <span title="Withdrawn from the portfolio in the first retirement year — strategies with Social Security on top withdraw more than ones it comes out of">
                    Year 1
                  </span>
                </th>
                <th className="px-2 py-1.5 text-right font-medium">Avg/yr</th>
                <th className="px-2 py-1.5 text-right font-medium">Min/yr</th>
                <th className="px-2 py-1.5 text-right font-medium">Max/yr</th>
                <th className="py-1.5 pl-2 text-right font-medium">Legacy</th>
              </tr>
            </thead>
            <tbody>
              {strategies.map((s, i) => {
                const isActive = s.strategy === activeStrategy;
                return (
                  <tr
                    key={s.strategy}
                    className={`border-b ${isActive ? "bg-blue-900/20" : ""}`}
                  >
                    <td className="py-1.5 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 flex-shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              STRATEGY_COMPARISON_COLORS[
                                i % STRATEGY_COMPARISON_COLORS.length
                              ],
                          }}
                        />
                        <span
                          className={`text-primary ${isActive ? "font-semibold" : ""}`}
                        >
                          {s.shortLabel}
                          {isActive && (
                            <span className="text-micro ml-1 text-blue-400">
                              (active)
                            </span>
                          )}
                        </span>
                      </div>
                    </td>
                    <td className="text-faint px-2 py-1.5 text-right tabular-nums">
                      {s.failureYear != null ? (
                        <span
                          title={
                            s.failureReason === "depleted"
                              ? "Retirement money runs out"
                              : s.failureReason === "penaltyGap"
                                ? "Money locked by early-withdrawal penalties"
                                : "Spending can't be fully funded"
                          }
                        >
                          {s.failureYear}
                        </span>
                      ) : (
                        <span className="text-green-400">Never</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {s.successRate !== null ? (
                        <span
                          className={
                            RATE_TONE_CLASS[simulationRateTone(s.successRate)]
                          }
                        >
                          {formatSuccessPercent(s.successRate)}
                        </span>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {s.spendingStabilityRate !== null ? (
                        <span
                          className={
                            RATE_TONE_CLASS[
                              simulationRateTone(s.spendingStabilityRate)
                            ]
                          }
                        >
                          {formatSuccessPercent(s.spendingStabilityRate)}
                        </span>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {s.budgetStabilityRate !== null ? (
                        <span
                          className={
                            RATE_TONE_CLASS[
                              simulationRateTone(s.budgetStabilityRate)
                            ]
                          }
                        >
                          {formatSuccessPercent(s.budgetStabilityRate)}
                        </span>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).year1Spending,
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).avgSpending,
                      )}
                    </td>
                    <td className="text-faint px-2 py-1.5 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).year1Withdrawal,
                      )}
                    </td>
                    <td className="text-faint px-2 py-1.5 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).avgWithdrawal,
                      )}
                    </td>
                    <td className="text-faint px-2 py-1.5 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).minWithdrawal,
                      )}
                    </td>
                    <td className="text-faint px-2 py-1.5 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).maxWithdrawal,
                      )}
                    </td>
                    <td className="text-faint py-1.5 pl-2 text-right tabular-nums">
                      {formatCurrency(
                        strategySummary(s.yearByYear, deflate).legacy,
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      }

      {/* Chart */}
      <StrategyComparisonChart
        chartMetric={chartMetric}
        setChartMetric={setChartMetric}
        chartData={chartData}
        strategies={strategies}
        activeStrategy={activeStrategy}
      />
      {/* Strategy Analyzer — opt-in */}
      <StrategyAnalyzer
        analyzerEnabled={analyzerEnabled}
        setAnalyzerEnabled={setAnalyzerEnabled}
        analyzerQuery={analyzerQuery}
      />
    </Card>
  );
}
