/** The Relocation tool's earliest safe move: the first of the current scenario's working years
 *  whose move still succeeds, each tried in order. A later move can be worse (it drops a sale's
 *  gain or a cheaper year dated before it), so no year is skipped. */
import type { EngineYearProjection } from "@/lib/pure/engine/types/index";

/** The earliest year the household can move and still have its plan hold,
 *  its age then, and the portfolio it needs going into that year. */
export function earliestSafeMove(
  viable: (moveYear: number) => boolean,
  currentAccRows: Pick<
    EngineYearProjection,
    "year" | "age" | "retirementBalance"
  >[],
  relocationFiTarget: number,
  isViableNow: boolean,
  engineBaseYear: number,
  currentAge: number,
  currentPayload: { portfolioTotal: number },
) {
  // "Now" is the projection's year 0 — the snapshot's year — like
  // every row the search below can return.
  if (isViableNow)
    return {
      earliestRelocateYear: engineBaseYear,
      earliestRelocateAge: Math.floor(currentAge),
      recommendedPortfolioToRelocate: currentPayload.portfolioTotal,
    };
  const found = currentAccRows.findIndex((row) => viable(row.year));
  if (found < 0)
    return {
      earliestRelocateYear: null,
      earliestRelocateAge: null,
      recommendedPortfolioToRelocate: relocationFiTarget,
    };
  const foundRow = currentAccRows[found]!;
  return {
    earliestRelocateYear: foundRow.year,
    earliestRelocateAge: Math.floor(foundRow.age),
    // The move happens at the START of foundRow.year, so what's needed
    // is the balance going into it: the prior year's end (or today's).
    recommendedPortfolioToRelocate:
      found > 0
        ? currentAccRows[found - 1]!.retirementBalance
        : currentPayload.portfolioTotal,
  };
}
