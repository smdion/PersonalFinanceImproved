// Pay labels: pay periods, bonus destinations and payday weeks.

import type { PayPeriod, SalaryDivisor } from "../enum-values";
import { isPayPeriod } from "../pay-periods";

export const PAY_PERIOD_LABELS: Record<PayPeriod, string> = {
  weekly: "Weekly",
  biweekly: "Biweekly",
  semimonthly: "Semimonthly",
  monthly: "Monthly",
};
/** The label for a stored pay period; an unknown one is shown as stored. */
export function payPeriodLabel(payPeriod: string): string {
  return isPayPeriod(payPeriod) ? PAY_PERIOD_LABELS[payPeriod] : payPeriod;
}

/** "Salary ÷" choices (Salary Profile entry `salaryDivisor`). */
export const SALARY_DIVISOR_OPTIONS = [
  {
    value: "pay_periods",
    label: "Pay periods",
    title:
      "Each check is the salary ÷ the pay schedule's usual periods (26 biweekly): a 27-payday year pays an extra check.",
  },
  {
    value: "paydays",
    label: "Year's paydays",
    title:
      "Each check is the salary ÷ the year's own paydays (27 in a 27-payday year): the year's pay stays the salary.",
  },
] as const satisfies readonly {
  value: SalaryDivisor;
  label: string;
  title: string;
}[];

/** "Bonus goes to" choices (Salary Profile entry `bonusDestination`). */
export const BONUS_DESTINATION_OPTIONS = [
  { value: "budget", label: "Budget" },
  { value: "spending", label: "Extra spending" },
] as const;

/** Which biweekly payday week a job is on. */
export const PAY_WEEK_LABELS: Record<string, string> = {
  even: "Even weeks",
  odd: "Odd weeks",
  na: "—",
};
