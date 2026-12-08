import type { Dispatch, SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils/format";
import type { ExtraPaycheckRoutingData } from "@/lib/db/schema-pg";
import { SimpleGrowthEditor, type YearlyGrowth } from "./extra-paycheck-growth";

/** The per-job growth editor; hidden when `baseNetPay` is null (no pay today). */
export function GrowthSettings({
  projectionYears,
  baseNetPay,
  baseYearDisplay,
  yearlyGrowth,
  setYearlyGrowth,
  routing,
  saveGrowthMutation,
  job,
}: {
  projectionYears: number;
  baseNetPay: number | null;
  baseYearDisplay: number;
  yearlyGrowth: YearlyGrowth;
  setYearlyGrowth: Dispatch<SetStateAction<YearlyGrowth>>;
  routing: ExtraPaycheckRoutingData | null;
  saveGrowthMutation: {
    mutate: (input: { jobId: number; yearlyGrowth: YearlyGrowth }) => void;
    isPending: boolean;
  };
  job: { id: number };
}) {
  return (
    <>
      {/* Growth editor — per-person, persisted */}
      {projectionYears > 0 && baseNetPay !== null && (
        <div className="border-subtle bg-surface-sunken/30 space-y-2.5 rounded border p-3">
          <SimpleGrowthEditor
            projectionYears={projectionYears}
            baseNetPay={baseNetPay}
            baseYear={baseYearDisplay}
            yearlyGrowth={yearlyGrowth}
            setYearlyGrowth={setYearlyGrowth}
          />
          <div className="border-subtle/50 flex flex-wrap items-center gap-3 border-t pt-2">
            <span className="text-caption text-faint">
              Base {formatCurrency(baseNetPay)}/check
              {routing?.baseYear
                ? ` · saved ${routing.baseYear}`
                : " · not yet saved"}
            </span>
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                saveGrowthMutation.mutate({
                  jobId: job.id,
                  yearlyGrowth,
                })
              }
              disabled={saveGrowthMutation.isPending}
            >
              {saveGrowthMutation.isPending
                ? "Applying…"
                : "Apply growth rates"}
            </Button>
            <span className="text-caption text-faint/60">
              Re-apply after salary changes
            </span>
          </div>
        </div>
      )}
    </>
  );
}
