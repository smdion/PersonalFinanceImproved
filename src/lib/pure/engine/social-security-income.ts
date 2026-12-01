/**
 * Social Security paid in a projection year: per person from each start age, else the household
 * figure. Entered in today's dollars and grown with general inflation (a trial's `inflationRate`),
 * so in today's dollars a benefit stays as entered.
 */
import { ageInYear } from "../../utils/date";
import { roundToCents } from "../../utils/math";
import { MONTHS_PER_YEAR } from "../../constants";
import type { ProjectionInput } from "./types/projection-result";

export function socialSecurityForYear(
  input: Pick<
    ProjectionInput,
    "socialSecurityEntries" | "socialSecurityAnnual" | "ssStartAge" | "asOfDate"
  >,
  year: number,
  age: number,
  /** Price level this year against the input's year (ctx.inflation). */
  ssGrowthFactor: number,
  share: PaidShare,
): {
  /** Paid this year, nominal. */
  ssIncome: number;
  /** The same benefits in today's dollars, as entered. */
  ssIncomeToday: number;
  /** This year's growth since the input's year (`ssIncome` / `ssIncomeToday`). */
  ssGrowthFactor: number;
  ssIncomeByPerson:
    { personId: number; personName: string; amount: number }[] | undefined;
} {
  const grown = (today: number, paid: number) =>
    roundToCents(today * ssGrowthFactor * paid);
  if (input.socialSecurityEntries && input.socialSecurityEntries.length > 0) {
    const entries = input.socialSecurityEntries.map((entry) => {
      const paid = personPaidShare(share, entry.personId);
      if (ageInYear(entry.birthYear, year) < entry.startAge)
        return { entry, today: 0, paid };
      const later = entry.fromSpouseFiling;
      const today =
        later && year >= later.year ? later.annualAmount : entry.annualAmount;
      return { entry, today, paid };
    });
    const ssIncomeByPerson = entries.map(({ entry, today, paid }) => ({
      personId: entry.personId,
      personName: entry.personName,
      amount: grown(today, paid),
    }));
    return {
      ssIncome: ssIncomeByPerson.reduce((sum, e) => sum + e.amount, 0),
      ssIncomeToday: entries.reduce((sum, e) => sum + e.today * e.paid, 0),
      ssGrowthFactor,
      ssIncomeByPerson,
    };
  }
  const ssIncomeToday =
    age >= input.ssStartAge ? input.socialSecurityAnnual : 0;
  return {
    ssIncome: grown(ssIncomeToday, share.spendingShare),
    ssIncomeToday: ssIncomeToday * share.spendingShare,
    ssGrowthFactor,
    ssIncomeByPerson: undefined,
  };
}

/** The share of the year paid: the year's spending share (a retired year 0 its months left,
 *  UD-01; else 1), and in a split year each earner's own work months (UD-02). */
export type PaidShare = {
  spendingShare: number;
  planShare: number;
  workMonths?: Readonly<Record<number, number>>;
};

/** A person's share of the year paid: in a split year their own retired months, the plan's share
 *  less their work months (none: retired all of it); else the year's spending share. */
const personPaidShare = (
  { spendingShare, planShare, workMonths }: PaidShare,
  personId: number,
) => {
  if (!workMonths) return spendingShare;
  const worked = workMonths[personId];
  return worked === undefined
    ? planShare
    : planShare - worked / MONTHS_PER_YEAR;
};
