import {
  getExtraPaycheckMonthKeys,
  isExtraPaycheckBudgetMode,
} from "./extra-paycheck-months";

type RoutedJob = {
  employerName: string;
  payPeriod: string | null;
  anchorPayDate: string | null;
  extraPaycheckRouting:
    | { rules?: unknown[]; enabled?: boolean; baseNetPayPerCheck?: number }
    | null
    | undefined;
};

/**
 * A year's extra-paycheck money routed to savings: each Savings-mode job's 3-payday months
 * times its saved base net pay per check. A job with such months and no saved base adds
 * nothing and is named in `noBasePay`, never counted as $0 unnamed.
 */
export function extraPaycheckSavingsForYear(
  jobs: readonly RoutedJob[],
  year: number,
): { total: number; noBasePay: string[] } {
  let total = 0;
  const noBasePay: string[] = [];
  for (const job of jobs) {
    const routing = job.extraPaycheckRouting;
    if (!job.payPeriod || !job.anchorPayDate) continue;
    if (isExtraPaycheckBudgetMode(routing)) continue;
    const months = getExtraPaycheckMonthKeys(
      new Date(`${job.anchorPayDate}T00:00:00Z`),
      job.payPeriod,
      `${year}-01-01`,
      12,
    ).length;
    if (months === 0) continue;
    const base = routing?.baseNetPayPerCheck;
    if (base === undefined) noBasePay.push(job.employerName);
    else total += months * Math.max(base, 0);
  }
  return { total, noBasePay };
}
