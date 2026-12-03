"use client";

/**
 * Actual vs where the plan expected the money by now, from the last finalized year. Shown
 * only while the plan's first year follows that year and it's still saving.
 */
import { HelpTip } from "@/components/ui/help-tip";
import { useDashboardProjection } from "@/lib/hooks/use-dashboard-projection";
import { yearSaving } from "@/lib/pure/retirement/year-saving";
import { planExpectedNow, yearFraction } from "@/lib/pure/retirement/plan-pace";
import { formatCurrency, formatPercent } from "@/lib/utils/format";

export function PlanPaceLine({
  actual,
  day,
  lastFinalized,
}: {
  actual: number;
  /** The day `actual` is from (YYYY-MM-DD). */
  day: string | null;
  lastFinalized: { year: number; balance: number } | null;
}) {
  const plan = useDashboardProjection().data?.result?.projectionByYear[0];
  const saving = plan && yearSaving(plan);
  if (
    !lastFinalized ||
    !day ||
    !plan ||
    !saving ||
    plan.year !== lastFinalized.year + 1 ||
    Number(day.slice(0, 4)) !== plan.year
  )
    return null;
  // A working year's money comes in through the year (a part year's, at its yearly rate); a
  // split year's work months' is credited at its start, as the engine credits it.
  const atStart = saving.credited === "atStart";
  const contributions = atStart
    ? saving.amount
    : saving.amount / (plan.proRateFraction || 1);
  const expected = planExpectedNow({
    yearStartBalance: lastFinalized.balance,
    annualRate: plan.annualizedReturnRate,
    yearContributions: atStart ? 0 : contributions,
    creditedAtStart: atStart ? contributions : 0,
    fraction: yearFraction(day, plan.year),
  });
  const gap = actual - expected;
  const added = atStart
    ? `adds the ${formatCurrency(contributions, 0)} your work months put in this year, employer money included. The plan counts all of it in from the year's start.`
    : `adds that part of the ${formatCurrency(contributions, 0)} a year the plan contributes, employer money included.`;
  return (
    <div className="text-caption text-muted flex justify-between gap-2">
      <span>
        Projected by now
        <HelpTip
          text={`What your retirement projection counted on for today. It starts from your ${lastFinalized.year} year-end balance of ${formatCurrency(lastFinalized.balance, 0)}, grows it at the plan's ${formatPercent(plan.annualizedReturnRate, 1)} a year for the part of ${plan.year} gone by, and ${added} Ahead or behind can come from returns or from contributing more or less than the plan.`}
        />
      </span>
      <span className="whitespace-nowrap">
        {formatCurrency(expected, 0)} ·{" "}
        <span className={gap >= 0 ? "text-green-600" : "text-red-600"}>
          {formatCurrency(Math.abs(gap), 0)} {gap >= 0 ? "ahead" : "behind"}
        </span>
      </span>
    </div>
  );
}
