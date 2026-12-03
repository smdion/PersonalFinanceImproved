/** A projected year's phase: a working year, or a retirement year with its Portfolio-parented balances. */
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import type { ProjectionInput } from "../types/projection-result";
import type {
  ProjectionContext,
  ProjectionLoopState,
  YearPhase,
} from "./types";

/** Whether `year` runs as a working year: every year before the retirement year. The retirement
 *  year runs as one, year 0 included; its earners' work months in it are paid (UD-02). */
export const isWorkingYear = (
  input: Pick<ProjectionInput, "retirementYear">,
  year: number,
) => year < input.retirementYear;

/** This year's phase (`isWorkingYear`). A retirement year carries its Portfolio-parented balances. */
export function yearPhase(
  year: number,
  ctx: Pick<ProjectionContext, "input" | "indAccounts" | "indKey">,
  partBalances: ProjectionLoopState["indBalance"],
): YearPhase {
  if (isWorkingYear(ctx.input, year))
    return { isAccumulation: true, nonRetirement: undefined };
  return {
    isAccumulation: false,
    nonRetirement: computeNonRetirementExclusion(
      ctx.indAccounts,
      partBalances,
      ctx.indKey,
    ),
  };
}
