/** Each earner's followed job's federally taxable other pay for a full year of its checks: the
 *  engine's `otherWagesByPerson`, which it holds as a share of salary. */
import { getPeriodsPerYear } from "@/lib/config/pay-periods";
import { roundToCents, sumBy } from "@/lib/utils/math";
import { yearOtherPay } from "@/lib/pure/paycheck/paycheck-lines";
import type { EndedJobComp } from "./work-months";

/** By person, the followed jobs' other pay over a year of checks (cash or imputed, by its federal
 *  tax flag). `unsalaried`: a job with other pay and no salary to hold it as a share of, which
 *  counts none. */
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
  const people = [...new Set(counted.map((p) => p.job.personId))];
  const byPerson = Object.fromEntries(
    people.map((id) => {
      const own = counted.filter((p) => p.job.personId === id);
      return [id, roundToCents(sumBy(own, (p) => p.amount))];
    }),
  );
  return {
    byPerson: people.length > 0 ? byPerson : undefined,
    unsalaried: paid.filter((p) => p.salary <= 0).map((p) => p.job),
  };
}
