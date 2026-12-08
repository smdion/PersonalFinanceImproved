/** The contribution total a working-year row shows: its own saving and
 *  match, its savings rate, and its pro-rate line in a part year. */
import type { EngineAccumulationYear } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import { proRateMonths } from "./projection-columns";
import {
  moneyInShown,
  partsShown,
  paysSharedPart,
  specsShown,
} from "./parts-shown.model";
import {
  salaryShown,
  type SavingsRateShown,
} from "./projection-table-accum-row.model";
import { safeDivide } from "@/lib/utils/math";
import { ownContributionLabel } from "@/lib/config/display-labels";
import { getAccountTypeConfig } from "@/lib/config/account-types";
import { ownSaving } from "../own-saving";

/** What a row's contribution total shows: own saving (ownSaving, the ramp
 *  apart) and match of every part the row shows (moneyInShown). */
export function contributionShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
): { ownSaving: number; match: number } {
  const { saving, match } = moneyInShown(yearRow, personFilter);
  return { ownSaving: saving, match };
}

/** The total's own-saving label naming no owner: "Employee" only when every part that saved this
 *  year (overflow included) is a payroll plan's, an employer side; else "Contributions". */
export function ownTotalLabel(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
): string {
  return ownContributionLabel({
    isPayrollDeductible: partsShown(yearRow, personFilter)
      .filter((part) => ownSaving(part) > 0)
      .every((part) => getAccountTypeConfig(part.category).isPayrollDeductible),
  });
}

/** A row's savings rate: the shown own saving, with the match when the rate
 *  counts it, against the shown salary (salaryShown), pro-rated in a part
 *  year. A salary the year doesn't attribute rates nothing (the cell: ---). */
export function savingsRateShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
  rateIncludesMatch: boolean,
): SavingsRateShown {
  const saved = contributionShown(yearRow, personFilter);
  const fullSalary = salaryShown(yearRow, personFilter) ?? 0;
  const fraction = yearRow.proRateFraction;
  const salary =
    fraction != null && fraction > 0 ? fullSalary * fraction : fullSalary;
  const amount = saved.ownSaving + (rateIncludesMatch ? saved.match : 0);
  return {
    ofHousehold: personFilter === "all",
    amount,
    fullSalary,
    salary,
    rate: safeDivide(amount, salary),
    employeeRate: safeDivide(saved.ownSaving, salary),
  };
}

/** A full year of the specs paying the shown parts (specsShown); none for
 *  a person whose rows hold part of a shared spec (paysSharedPart), which
 *  lists under no single person. */
export function annualShown(
  specs: readonly {
    accountOwnerPersonIds?: number[] | null;
    baseAnnual: number;
  }[],
  personFilter: ProjectionState["personFilter"],
): number | undefined {
  if (personFilter !== "all" && paysSharedPart(specs, personFilter))
    return undefined;
  return specsShown(specs, personFilter).reduce(
    (sum, sp) => sum + sp.baseAnnual,
    0,
  );
}

/** A part year's pro-rate line: the shown own saving against a full year
 *  of the specs paying the shown parts (annualShown), deflated. */
export function proRateShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
  contributionSpecs: ProjectionState["contribSpecs"],
  deflate: ProjectionState["deflate"],
):
  { months: number; annualAmount: number; proRatedAmount: number } | undefined {
  if (yearRow.proRateFraction == null) return undefined;
  const annual = annualShown(contributionSpecs ?? [], personFilter);
  if (annual === undefined || annual <= 0) return undefined;
  return {
    months: proRateMonths(yearRow.proRateFraction),
    annualAmount: deflate(annual, yearRow.year),
    proRatedAmount: deflate(
      contributionShown(yearRow, personFilter).ownSaving,
      yearRow.year,
    ),
  };
}
