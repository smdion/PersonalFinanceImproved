/** A year's extra payday (a 27th or 53rd check): the checks a row's yearly money covers, and
 *  whether a check past them takes nothing from it. */
import type { ContributionMethod } from "@/lib/config/enum-values";
import type { CapPassed } from "./contribution-caps";
import type { CheckBasis } from "@/lib/pure/paycheck/year-paydays";

/** A row's covered checks (a fixed per-check amount: the periods; the rest: the divisor), and, for
 *  a row in an IRS limit group (the cap pass's `cap`), that its checks past them take nothing, as
 *  the cap pass counts only the schedule's periods; none when the year has no check past them. */
export function extraCheckFields(
  row: CapPassed & { contributionMethod: ContributionMethod | null },
  basis: CheckBasis,
) {
  const coveredChecks =
    row.contributionMethod === "fixed_per_period"
      ? basis.periodsPerYear
      : basis.salaryDivisor;
  if (basis.paydays === undefined || basis.paydays <= coveredChecks) return {};
  return { extraCheck: { coveredChecks, takesNothing: row.cap !== undefined } };
}
