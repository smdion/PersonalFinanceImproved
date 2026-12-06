import type { SpendingSource } from "../types/year-account-view";
import type { ProjectionInput } from "../types/projection-result";

/** Where a year's spending comes from, read before the year counts as retired. A figure typed
 *  for the year in its phase wins, except in a Rate-Seeded first year, which skips it; later
 *  years carry it. A Rate-Seeded retirement spends from the rate until one. */
export function spendingSourceOf(
  ctx: {
    input: Pick<
      ProjectionInput,
      "rateSeededDecumulationYear1" | "retirementYear"
    >;
    budgetOverrideMap: ReadonlyMap<number, number>;
  },
  state: { spendingState: { decumulationYearCount: number } },
  year: number,
  isAccumulation: boolean,
): SpendingSource {
  const { input, budgetOverrideMap } = ctx;
  const rateSeeded =
    !isAccumulation && input.rateSeededDecumulationYear1 === true;
  const seedYear = year - state.spendingState.decumulationYearCount;
  const phaseStart = isAccumulation
    ? -Infinity
    : rateSeeded
      ? seedYear + 1
      : input.retirementYear;
  if (budgetOverrideMap.has(year) && year >= phaseStart) return "typed";
  const typedYears = [...budgetOverrideMap.keys()];
  if (typedYears.some((y) => y >= phaseStart && y < year)) return "carried";
  return rateSeeded ? "rate" : "budget";
}
