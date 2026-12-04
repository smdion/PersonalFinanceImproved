import { isRetirementMoney } from "@/lib/config/account-types";
import { sumBy } from "@/lib/utils/math";

/** A year's employee contributions to retirement money, each as configured (money over a limit
 *  overflows and is saved too): every spec but the Portfolio-parented ones. The contribution
 *  rate is this over total compensation. */
export function retirementContributions(
  specs: readonly {
    baseAnnual: number;
    parentCategory?: string;
    configured?: { baseAnnual: number };
  }[],
): number {
  return sumBy(
    specs.filter((s) => isRetirementMoney(s.parentCategory)),
    (s) => (s.configured ?? s).baseAnnual,
  );
}
