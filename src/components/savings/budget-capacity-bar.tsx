"use client";

import React from "react";
import { formatCurrency } from "@/lib/utils/format";
import { HelpTip } from "@/components/ui/help-tip";
import { savingsPoolNotes } from "@/lib/config/display-labels/savings";
import type { SavingsPool } from "@/lib/pure/savings/savings-capacity";

function YearRangeSelector({
  projectionYears,
  setProjectionYears,
}: {
  projectionYears: number;
  setProjectionYears: (y: number) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      {[2, 3, 5, 10].map((y) => (
        <button
          key={y}
          onClick={() => setProjectionYears(y)}
          className={`rounded px-2 py-0.5 text-xs ${
            projectionYears === y
              ? "bg-blue-600 text-white"
              : "bg-surface-elevated text-faint hover:bg-surface-strong"
          }`}
        >
          {y}yr
        </button>
      ))}
    </div>
  );
}

export function BudgetCapacityBar({
  pool,
  totalMonthlyAllocation,
  projectionYears,
  setProjectionYears,
  budgetNote,
}: {
  pool: SavingsPool;
  totalMonthlyAllocation: number;
  projectionYears: number;
  setProjectionYears: (years: number) => void;
  budgetNote?: string;
}) {
  const maxMonthlyFunding = pool.surplus;
  const isOver =
    maxMonthlyFunding !== null && totalMonthlyAllocation > maxMonthlyFunding;
  const delta =
    maxMonthlyFunding !== null
      ? Math.abs(maxMonthlyFunding - totalMonthlyAllocation)
      : null;

  return (
    <div className="space-y-1">
      {/* Single-line toolbar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
        {/* Year range */}
        <div className="flex items-center gap-2">
          <span className="text-faint">Projection:</span>
          <YearRangeSelector
            projectionYears={projectionYears}
            setProjectionYears={setProjectionYears}
          />
        </div>

        {/* Capacity signal */}
        {maxMonthlyFunding !== null && (
          <div className="text-faint flex items-center gap-1.5">
            <HelpTip
              text={`Based on regular monthly pay (${budgetNote ?? "2 paychecks/month for biweekly"}). Extra paycheck months not included.`}
            />
            <span>
              {formatCurrency(totalMonthlyAllocation)} allocated of{" "}
              {formatCurrency(maxMonthlyFunding)} available
            </span>
            <span className="text-strong">·</span>
            <span
              className={`font-semibold ${isOver ? "text-red-500" : "text-green-600"}`}
            >
              {isOver
                ? `${formatCurrency(delta!)} over`
                : `${formatCurrency(delta!)} left`}
            </span>
          </div>
        )}
      </div>
      {savingsPoolNotes(pool.fill).map((note) => (
        <p key={note} className="text-caption text-amber-600">
          {note}
        </p>
      ))}
    </div>
  );
}
