/**
 * Social Security paid in a projection year: per person from each claim month, else the household
 * figure. Entered in today's dollars and grown with general inflation (a trial's `inflationRate`),
 * so in today's dollars a benefit stays as entered.
 */
import { roundToCents } from "../../utils/math";
import { MONTHS_PER_YEAR } from "../../constants";
import {
  shareOfYearOwed,
  socialSecurityStartMonth,
} from "@/lib/pure/retirement/social-security-start";
import { primaryPerson } from "./input-validation";
import type { ProjectionInput } from "./types/projection-result";

type Entry = NonNullable<ProjectionInput["socialSecurityEntries"]>[number];

export function socialSecurityForYear(
  input: Pick<
    ProjectionInput,
    | "socialSecurityEntries"
    | "socialSecurityAnnual"
    | "ssStartAge"
    | "asOfDate"
    | "people"
    | "primaryPersonId"
  >,
  year: number,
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
  const ownShare = (person: Person, claimAge: number, paid: number) =>
    Math.min(
      paid,
      shareOfYearOwed(
        socialSecurityStartMonth(person.birthYear, person.birthMonth, claimAge),
        year,
      ),
    );
  if (input.socialSecurityEntries && input.socialSecurityEntries.length > 0) {
    const entries = input.socialSecurityEntries.map((entry) => {
      const paid = personPaidShare(share, entry.personId);
      const own = ownShare(personOf(input, entry), entry.startAge, paid);
      return { entry, parts: entryParts(entry, own, paid, year) };
    });
    const ssIncomeByPerson = entries.map(({ entry, parts }) => ({
      personId: entry.personId,
      personName: entry.personName,
      amount: roundToCents(
        parts.reduce((sum, p) => sum + p.today * ssGrowthFactor * p.share, 0),
      ),
    }));
    return {
      ssIncome: ssIncomeByPerson.reduce((sum, e) => sum + e.amount, 0),
      ssIncomeToday: entries.reduce(
        (sum, e) => sum + e.parts.reduce((s, p) => s + p.today * p.share, 0),
        0,
      ),
      ssGrowthFactor,
      ssIncomeByPerson,
    };
  }
  const paid = ownShare(
    primaryPerson(input),
    input.ssStartAge,
    share.spendingShare,
  );
  return {
    ssIncome: roundToCents(input.socialSecurityAnnual * ssGrowthFactor * paid),
    ssIncomeToday: input.socialSecurityAnnual * paid,
    ssGrowthFactor,
    ssIncomeByPerson: undefined,
  };
}

type Person = ProjectionInput["people"][number];

/** An entry's person, from `people`. */
const personOf = (input: Pick<ProjectionInput, "people">, entry: Entry) => {
  const person = input.people.find((p) => p.personId === entry.personId);
  if (!person)
    throw new Error(
      `Social Security entry ${entry.personId} isn't among the household's people`,
    );
  return person;
};

/** An entry's year in parts paid at one amount: the own benefit for its months owed, and from
 *  the worker's claim month own plus the spousal excess. */
const entryParts = (entry: Entry, own: number, paid: number, year: number) => {
  const later = entry.fromSpouseFiling;
  if (!later) return [{ today: entry.annualAmount, share: own }];
  const withExcess = Math.min(paid, shareOfYearOwed(later, year));
  return [
    { today: entry.annualAmount, share: own - withExcess },
    { today: later.annualAmount, share: withExcess },
  ];
};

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
