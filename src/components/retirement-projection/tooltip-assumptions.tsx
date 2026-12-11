import type { AssumptionRow } from "./tooltip-assumptions.model";

/** The Projection chart tooltip's assumptions for its year. */
export function TooltipAssumptions({ rows = [] }: { rows?: AssumptionRow[] }) {
  return (
    <div className="text-muted mt-1 border-t border-white/10 pt-1">
      {rows.map(([label, text]) => (
        <div key={label} className="flex justify-between gap-4">
          <span>{label}</span>
          <span className="text-right tabular-nums">{text}</span>
        </div>
      ))}
    </div>
  );
}
