"use client";

import { SegmentedControl } from "@/components/ui/segmented-control";

/** What `paycheck.computeSummary` says about its year: the year priced on, the year none
 *  picked prices on, and every year it can price (stored limits), newest first. */
type TaxYearChoice = {
  taxYear: number;
  defaultTaxYear: number;
  taxYears: readonly number[];
};

/** The Tax Year chips of the Paycheck page and the What-If tab: the priced year chosen, and a
 *  note when it isn't the default. Picking the default picks none (`undefined`). With one year
 *  there is nothing to pick, so nothing shows. */
export function TaxYearChips({
  choice,
  onPick,
}: {
  choice: TaxYearChoice | undefined;
  onPick: (year: number | undefined) => void;
}) {
  if (!choice || choice.taxYears.length < 2) return null;
  const { taxYear, defaultTaxYear, taxYears } = choice;
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted text-xs">Tax Year:</span>
      <SegmentedControl
        value={taxYear}
        options={taxYears.map((year) => ({ value: year, label: String(year) }))}
        onChange={(year) => onPick(year === defaultTaxYear ? undefined : year)}
        ariaLabel="Tax year"
        look="pill"
      />
      {taxYear !== defaultTaxYear && (
        <span className="text-xs font-medium text-amber-600">
          Comparing {taxYear} tables
        </span>
      )}
    </div>
  );
}
