/** The contribution total a working-year row shows: its own saving and
 *  match, and its pro-rate line in a part year. */
import type { EngineAccumulationYear } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import { ownSaving } from "../own-saving";
import { proRateMonths } from "./projection-columns";
import { rowsShown } from "./parts-shown.model";

/** What a row's contribution total shows: own saving (ownSaving, the ramp
 *  apart) and match, of the filtered person's accounts or the household. */
export function contributionShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
): { ownSaving: number; match: number } {
  if (personFilter === "all")
    return { ownSaving: yearRow.totalEmployee, match: yearRow.totalEmployer };
  const mine = rowsShown(yearRow, personFilter);
  return {
    ownSaving: mine.reduce((sum, ia) => sum + ownSaving(ia), 0),
    match: mine.reduce((sum, ia) => sum + ia.employerMatch, 0),
  };
}

/** A part year's pro-rate line: the shown own saving against a full year
 *  of the shown person's specs (every spec with no filter), deflated. */
export function proRateShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
  contributionSpecs: ProjectionState["contribSpecs"],
  deflate: ProjectionState["deflate"],
):
  { months: number; annualAmount: number; proRatedAmount: number } | undefined {
  if (yearRow.proRateFraction == null) return undefined;
  const annual = (contributionSpecs ?? [])
    .filter((sp) => personFilter === "all" || sp.personId === personFilter)
    .reduce((sum, sp) => sum + sp.baseAnnual, 0);
  if (annual <= 0) return undefined;
  return {
    months: proRateMonths(yearRow.proRateFraction),
    annualAmount: deflate(annual, yearRow.year),
    proRatedAmount: deflate(
      contributionShown(yearRow, personFilter).ownSaving,
      yearRow.year,
    ),
  };
}
