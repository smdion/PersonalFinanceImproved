import type { SpendingSource } from "../types/year-account-view";
import type { ProjectionInput } from "../types/projection-result";

/** Where a year's spending comes from, given the year retirement spending was seeded (null in a
 *  working year). A figure typed for the year in its phase's projected years wins, except in a
 *  Rate-Seeded first year; later years carry it. A Rate-Seeded retirement spends the rate until one. */
export function spendingSourceOf(
  ctx: {
    input: Pick<ProjectionInput, "rateSeededDecumulationYear1" | "asOfDate">;
    budgetOverrideMap: ReadonlyMap<number, number>;
  },
  seedYear: number | null,
  year: number,
): SpendingSource {
  const { input, budgetOverrideMap } = ctx;
  const rateSeeded =
    seedYear !== null && input.rateSeededDecumulationYear1 === true;
  // The phase's first projected year: a figure typed before it isn't spent, so it carries nothing.
  const phaseStart =
    seedYear === null
      ? input.asOfDate.getFullYear()
      : seedYear + (rateSeeded ? 1 : 0);
  if (budgetOverrideMap.has(year) && year >= phaseStart) return "typed";
  const typedYears = [...budgetOverrideMap.keys()];
  if (typedYears.some((y) => y >= phaseStart && y < year)) return "carried";
  return rateSeeded ? "rate" : "budget";
}
