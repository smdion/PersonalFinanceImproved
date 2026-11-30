/** A projected year's phase: a working year, or a retirement year with its Portfolio-parented balances. */
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import type {
  ProjectionContext,
  ProjectionLoopState,
  YearPhase,
} from "./types";

/** Whether this year runs as a working year (UD-02): retiring in year 0
 *  after its start runs it as a pro-rated working year; any other
 *  retirement year runs whole. A retirement year carries its Portfolio-parented balances. */
export function yearPhase(
  input: Pick<ProjectionContext["input"], "retirementYear">,
  year: number,
  yearIndex: number,
  ctx: Pick<ProjectionContext, "firstYearFraction" | "indAccounts" | "indKey">,
  partBalances: ProjectionLoopState["indBalance"],
): YearPhase {
  const isAccumulation =
    year < input.retirementYear ||
    (yearIndex === 0 &&
      year === input.retirementYear &&
      ctx.firstYearFraction < 1);

  if (isAccumulation) return { isAccumulation, nonRetirement: undefined };
  return {
    isAccumulation,
    nonRetirement: computeNonRetirementExclusion(
      ctx.indAccounts,
      partBalances,
      ctx.indKey,
    ),
  };
}
