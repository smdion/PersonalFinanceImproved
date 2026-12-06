/** Each earner's one followed job's federally taxable other pay for a full year of its checks: the
 *  engine's `otherWagesByPerson`, which it holds as a share of salary. */
import { getPeriodsPerYear } from "@/lib/config/pay-periods";
import { roundToCents } from "@/lib/utils/math";
import { yearOtherPay } from "@/lib/pure/paycheck/paycheck-lines";
import type { EndedJobComp } from "./work-months";

/** By person, their one followed job's other pay over a year of checks (cash or imputed, by its
 *  federal tax flag); `followed` holds a job per person at most (`projectionJobs`). `unsalaried`:
 *  a job with other pay and no salary to hold it as a share of, which counts none. */
export function followedOtherWages<J extends { id: number; personId: number }>(
  followed: readonly J[],
  compOf: (jobId: number) => EndedJobComp | undefined,
) {
  const paid = followed.flatMap((job) => {
    const comp = compOf(job.id);
    if (!comp) return [];
    const checks = getPeriodsPerYear(comp.calendar.payPeriod);
    const amount = yearOtherPay(comp.earnings, checks).otherFederalTaxable;
    return amount > 0 ? [{ job, amount, salary: comp.salary }] : [];
  });
  const counted = paid.filter((p) => p.salary > 0);
  return {
    byPerson:
      counted.length > 0
        ? Object.fromEntries(
            counted.map((p) => [p.job.personId, roundToCents(p.amount)]),
          )
        : undefined,
    unsalaried: paid.filter((p) => p.salary <= 0).map((p) => p.job),
  };
}
