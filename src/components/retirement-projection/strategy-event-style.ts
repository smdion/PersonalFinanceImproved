/** Guardrail/strategy event marker styles, shared by the chart markers and the table tooltip. Kept apart from projection-display.ts: it reads the strategy config (withdrawal-strategies.ts, large), and pages that only need tooltip colors (brokerage) must not bundle it. */
import { runningStrategyConfig } from "@/lib/config/stored-withdrawal-strategy";
import { formatPercent } from "@/lib/utils/format";
import { CHART_COLORS } from "@/lib/utils/colors";

type StrategyEventStyle = {
  color: string;
  label: string;
  tooltipText: string;
};

/** Per-strategy spending-adjustment event styling, keyed by
 *  `EngineDecumulationYear.strategyAction`. Percent context comes from the
 *  household's own settings (the % actually applied that year). */
export function buildStrategyEventStyle(
  engineSettings:
    | ({
        withdrawalStrategy?: string | null;
        gkIncreasePct?: string | number | null;
        gkDecreasePct?: string | number | null;
        vdCeilingPercent?: string | number | null;
      } & Readonly<Record<string, unknown>>)
    | null
    | undefined,
): Record<string, StrategyEventStyle> {
  const pct = (v: unknown) => (v != null ? formatPercent(Number(v), 0) : null);
  const gkIncreasePct = pct(engineSettings?.gkIncreasePct);
  const gkDecreasePct = pct(engineSettings?.gkDecreasePct);
  const vdCeilingPercent = pct(engineSettings?.vdCeilingPercent);
  // The active strategy's floor field: its stored column, and what it bounds.
  const floorField = runningStrategyConfig(
    engineSettings?.withdrawalStrategy ?? "",
  ).paramFields.find((f) => f.key === "floorPercent");
  const floorPercent = floorField && pct(engineSettings?.[floorField.column]);
  const yearOverYear = floorField?.yearOverYear === true;

  return {
    increase: {
      color: CHART_COLORS.guardrailIncreaseMarker,
      label: gkIncreasePct ? `▲ raise +${gkIncreasePct}` : "▲ raise",
      tooltipText: `Upper guardrail triggered — spending raised${gkIncreasePct ? ` ${gkIncreasePct}` : ""}`,
    },
    decrease: {
      color: CHART_COLORS.guardrailDecreaseMarker,
      label: gkDecreasePct ? `▼ cut -${gkDecreasePct}` : "▼ cut",
      tooltipText: `Lower guardrail triggered — spending cut${gkDecreasePct ? ` ${gkDecreasePct}` : ""}`,
    },
    skip_inflation: {
      color: CHART_COLORS.guardrailSkipInflationMarker,
      label: "⏸ no raise",
      tooltipText:
        "Withdrawal rule — inflation raise skipped after a loss year",
    },
    ceiling_applied: {
      color: CHART_COLORS.guardrailIncreaseMarker,
      label: vdCeilingPercent ? `▲ capped @${vdCeilingPercent}` : "▲ capped",
      tooltipText: `Year-over-year ceiling reached${vdCeilingPercent ? ` (max +${vdCeilingPercent}/yr)` : ""} — raise capped, real spending still rose just not as much as your balance alone would set`,
    },
    vpw_cap: {
      color: CHART_COLORS.guardrailIncreaseMarker,
      label: "▲ at cap",
      tooltipText:
        "VPW's percentage has reached its cap — it holds there from now on",
    },
    floor_applied: {
      color: CHART_COLORS.guardrailSkipInflationMarker,
      label:
        yearOverYear && floorPercent ? `▼ floor @${floorPercent}` : "▼ floor",
      tooltipText: yearOverYear
        ? `Year-over-year floor reached${floorPercent ? ` (max -${floorPercent}/yr)` : ""} — cut limited, real spending still fell just not as much as your balance alone would set`
        : `Nominal floor reached${floorPercent ? ` (${floorPercent} of your initial withdrawal)` : ""} — spending held at the floor instead of following your balance down further`,
    },
  };
}
