import { formatPercent } from "@/lib/utils/format";
import { RAISE_WORDS } from "@/lib/config/display-labels";

type TooltipAssumptionsProps = { d: Record<string, unknown> };

/** The Projection chart tooltip's assumptions for its year. */
export function TooltipAssumptions({ d }: TooltipAssumptionsProps) {
  return (
    <div className="text-muted mt-1 border-t border-white/10 pt-1">
      <div className="flex justify-between gap-4">
        <span>Assumed return</span>
        <span className="tabular-nums">
          {formatPercent(Number(d._planReturn), 1)}
        </span>
      </div>
      {d._simReturn != null && (
        <div className="flex justify-between gap-4">
          <span>Simulation return</span>
          <span className="tabular-nums">
            {formatPercent(Number(d._simReturn), 1)} ±{" "}
            {formatPercent(Number(d._simVolatility), 1)}
          </span>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <span>Inflation</span>
        <span className="tabular-nums">
          {formatPercent(Number(d._inflation), 1)}
          {d._simInflationSd != null &&
            ` ± ${formatPercent(Number(d._simInflationSd), 1)}`}
        </span>
      </div>
      {typeof d._salaryRaise === "string" && (
        <div className="flex justify-between gap-4">
          <span>{RAISE_WORDS.salary}</span>
          <span className="text-right tabular-nums">{d._salaryRaise}</span>
        </div>
      )}
      {typeof d._spendingRaise === "string" && (
        <div className="flex justify-between gap-4">
          <span>{RAISE_WORDS.spending}</span>
          <span className="text-right tabular-nums">{d._spendingRaise}</span>
        </div>
      )}
      {d._pricesP50 != null && Number(d._pricesP75) > 1 && (
        <div className="flex justify-between gap-4">
          <span>Prices vs today</span>
          <span className="tabular-nums">
            ×{Number(d._pricesP50).toFixed(2)} (likely ×
            {Number(d._pricesP25).toFixed(2)}–{Number(d._pricesP75).toFixed(2)})
          </span>
        </div>
      )}
      {d._gkAnchor != null && (
        <div className="flex justify-between gap-4">
          <span>Anchor rate</span>
          <span className="tabular-nums">
            {formatPercent(Number(d._gkAnchor), 2)}
            {d._gkAnchorP25 != null &&
              ` (likely ${formatPercent(Number(d._gkAnchorP25), 1)}–${formatPercent(Number(d._gkAnchorP75), 1)})`}
          </span>
        </div>
      )}
    </div>
  );
}
