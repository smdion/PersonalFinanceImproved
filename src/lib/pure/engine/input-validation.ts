/**
 * Engine input validation: the warnings a run starts with, and the rates it
 * clamps before the year loop reads them.
 */
import type { ProjectionInput } from "./types/projection-result";
import { socialSecurityStartMonth } from "@/lib/pure/retirement/social-security-start";
import { formatPercent } from "../../utils/percent";
import { MONTHS_PER_YEAR } from "../../constants";
import {
  clampInflationRate,
  clampPostRetirementRaise,
} from "@/lib/pure/simulation/inflation-rate";
import { bookedTaxType } from "../../config/tax-treatment-buckets";
import { planMonthsLeft } from "@/lib/pure/household/household-timeline";
import { startingSalaryOf } from "./projection-year-handlers/other-wages";

/**
 * Validate and clamp engine inputs. Pushes warnings for any clamped values.
 * Returns sanitized copies of fields that may need clamping.
 */
export function validateEngineInputs(
  input: ProjectionInput,
  warnings: string[],
): {
  salaryGrowthRate: number;
  inflationRate: number;
  postRetirementRaise: number | undefined;
} {
  // Setup notes the caller resolved while building the input (e.g. a
  // chosen account that doesn't qualify) — shown with the result's.
  warnings.push(...(input.inputWarnings ?? []));
  // The opening parts are the starting money: the engine has nothing to
  // start from without them (synthetic parts stand in for no account).
  if (input.individualAccounts.length === 0)
    throw new Error("The engine input has no account parts to start from");
  // Parts arrive booked: each part's tax type is its category's own.
  for (const ia of input.individualAccounts) {
    const booked = bookedTaxType(ia.category, ia.taxType);
    if (booked !== ia.taxType)
      throw new Error(
        `Part "${ia.name}" (${ia.category}) has tax type "${ia.taxType}", which its account type books as "${booked}"`,
      );
  }
  // A NaN age would read as "nobody 65+" and turn on the ACA logic.
  const ages = [input.currentAge, ...(input.perPersonBirthYears ?? [])];
  if (!ages.every(Number.isFinite))
    throw new Error("A person's age or birth year is not a number");
  warnings.push(...unknownOwnerNotes(input));
  validateOneBirthYearPerPerson(input);
  validateWorkMonths(input);
  validateJobStarts(input);
  validateWagesBefore(input);
  // A blank raise stays absent; the inflation path and RMD smoothing read it.
  let { salaryGrowthRate, inflationRate, postRetirementRaise } = input;

  // Each earner's raise is their own, else the household's (year-salary.ts, where pay floors at
  // $0, so a rate below -100% reads as -100%). Each rate the year reads warns once.
  const earners = Object.keys(input.salaryByPerson ?? {});
  const own = earners.map((pid) => input.salaryGrowthRateByPerson?.[+pid]);
  if (salaryGrowthRate < -1) {
    if (earners.length === 0 || own.includes(undefined))
      warnings.push(
        `Salary growth rate clamped from ${formatPercent(salaryGrowthRate, 1)} to -100%`,
      );
    salaryGrowthRate = -1;
  }
  for (const rate of own)
    if (rate !== undefined && rate < -1)
      warnings.push(
        `A person's salary growth rate clamped from ${formatPercent(rate, 1)} to -100%`,
      );

  const clampedInflation = clampInflationRate(inflationRate);
  if (!Object.is(clampedInflation, inflationRate)) {
    warnings.push(
      `Inflation rate clamped from ${formatPercent(inflationRate, 1)} to ${formatPercent(clampedInflation)}`,
    );
    inflationRate = clampedInflation;
  }

  const clampedRaise = clampPostRetirementRaise(postRetirementRaise);
  if (
    clampedRaise !== undefined &&
    !Object.is(clampedRaise, postRetirementRaise)
  ) {
    warnings.push(
      `Post-retirement raise rate clamped to ${formatPercent(clampedRaise)}`,
    );
    postRetirementRaise = clampedRaise;
  }

  if (input.returnRates.length === 0) {
    warnings.push("No return rates configured — investment growth will be 0%");
  }

  if (
    input.contributionSpecs &&
    input.contributionSpecs.length > 0 &&
    input.contributionSpecs.every((s) => s.baseAnnual === 0 && s.value === 0)
  ) {
    warnings.push("All contribution accounts have $0 contributions configured");
  }

  return { salaryGrowthRate, inflationRate, postRetirementRaise };
}

/** The primary person: `primaryPersonId`'s, else the first in `people`. */
export function primaryPerson(
  input: Pick<ProjectionInput, "people" | "primaryPersonId">,
): ProjectionInput["people"][number] {
  const { people, primaryPersonId } = input;
  const primary =
    primaryPersonId == null
      ? people[0]
      : people.find((p) => p.personId === primaryPersonId);
  if (!primary) throw new Error("The engine input names no primary person");
  return primary;
}

/** A Social Security entry's person is in `people` with its birth year, and a
 *  spousal excess starts after the entry's own claim month. */
function validateSocialSecurityEntry(
  entry: NonNullable<ProjectionInput["socialSecurityEntries"]>[number],
  people: ProjectionInput["people"],
): void {
  const person = people.find((p) => p.personId === entry.personId);
  if (!person || person.birthYear !== entry.birthYear)
    throw new Error(
      `Social Security entry ${entry.personId} (born ${entry.birthYear}) isn't among the household's people`,
    );
  const later = entry.fromSpouseFiling;
  if (!later) return;
  const own = socialSecurityStartMonth(
    person.birthYear,
    person.birthMonth,
    entry.startAge,
  );
  if (later.year * 12 + later.month <= own.year * 12 + own.month)
    throw new Error(
      `Social Security entry ${entry.personId}'s spousal excess doesn't start after its own claim month`,
    );
}

/** One note per account (its tax parts share it) whose stored owner isn't among
 *  `people`. Its parts run with no owner's birth (`context.ts`), so no person's
 *  figures count them. */
function unknownOwnerNotes(input: ProjectionInput): string[] {
  const ids = new Set(input.people.map((p) => p.personId));
  const notes = input.individualAccounts
    .filter((ia) => ia.ownerPersonId != null && !ids.has(ia.ownerPersonId))
    .map(
      (ia) =>
        `Account "${ia.name}" names an owner who isn't among the household's people. No person's age rules apply to it: early-withdrawal age, RMDs and QCDs. Its money still counts in the household's figures. Set its owner so its age rules apply.`,
    );
  return [...new Set(notes)];
}

/** A person's birth year is the one in `people`: each Social Security entry
 *  has one, `currentAge` is the primary's in the as-of year, and
 *  `perPersonBirthYears`, when sent, holds the same years. */
function validateOneBirthYearPerPerson(input: ProjectionInput): void {
  const { people } = input;
  for (const entry of input.socialSecurityEntries ?? [])
    validateSocialSecurityEntry(entry, people);
  const primary = primaryPerson(input);
  const primaryAge = input.asOfDate.getFullYear() - primary.birthYear;
  if (input.currentAge !== primaryAge)
    throw new Error(
      `currentAge ${input.currentAge} disagrees with person ${primary.personId}'s birth year ${primary.birthYear} (age ${primaryAge})`,
    );
  const sent = input.perPersonBirthYears;
  const sorted = (years: readonly number[]) => [...years].sort((a, b) => a - b);
  const expected = sorted(people.map((p) => p.birthYear));
  if (sent && sorted(sent).join() !== expected.join())
    throw new Error(
      `perPersonBirthYears ${sent.join(", ")} disagree with the people's birth years ${expected.join(", ")}`,
    );
}

/** Each year-0 start of work is whole months into the year, 0 to 11, and names one of the
 *  household's people. */
function validateJobStarts(input: ProjectionInput): void {
  const starts = input.firstYearJobStarts;
  if (starts === undefined) return;
  const months = Object.values(starts);
  const inYear = (m: number) =>
    Number.isInteger(m) && m >= 0 && m < MONTHS_PER_YEAR;
  if (!months.every(inYear))
    throw new Error(
      `Year-0 job starts must each be 0 to 11 months in: ${months.join(", ")}`,
    );
  namesHouseholdPeople(input, starts, "Year-0 job starts");
}

/** Each person's wages in a by-person wage input are a finite amount, 0 or more, and name one
 *  of the household's people. */
function validateWagesByPerson(
  input: ProjectionInput,
  wages: Record<number, number> | undefined,
  what: string,
): void {
  if (wages === undefined) return;
  const amounts = Object.values(wages);
  if (!amounts.every((w) => Number.isFinite(w) && w >= 0))
    throw new Error(`${what} must each be 0 or more: ${amounts.join(", ")}`);
  namesHouseholdPeople(input, wages, what);
}

/** Year-0 wages before the plan; and other wages, each an earner's with a year-0 salary above 0
 *  to hold them as a share of (`startingSalaryOf`). */
function validateWagesBefore(input: ProjectionInput): void {
  const what = "Year-0 wages before the plan";
  validateWagesByPerson(input, input.firstYearWagesBefore, what);
  const other = input.otherWagesByPerson;
  validateWagesByPerson(input, other, "Other wages");
  const unpaid = Object.keys(other ?? {}).filter(
    (id) => !(Number(startingSalaryOf(input, Number(id))) > 0),
  );
  if (unpaid.length > 0)
    throw new Error(
      `Other wages name person ${unpaid.join(", ")}, who has no salary to hold them as a share of`,
    );
}

/** Throws when a by-person input names someone outside the household's people. */
function namesHouseholdPeople(
  input: ProjectionInput,
  byPerson: Record<number, number>,
  what: string,
): void {
  const ids = new Set(input.people.map((p) => String(p.personId)));
  const strays = Object.keys(byPerson).filter((id) => !ids.has(id));
  if (strays.length > 0)
    throw new Error(
      `${what} name person ${strays.join(", ")}, who isn't among the household's people`,
    );
}

/** Each earner's retirement-year work months are a number of months, 0 to 12, or in year 0 to its
 *  months left; two earners' are paid each by their own pay, so they need `salaryByPerson`, with
 *  every earner in it. */
function validateWorkMonths(input: ProjectionInput): void {
  const work = input.retirementYearWorkMonths;
  if (work === undefined) return;
  const months = Object.values(work);
  const most =
    input.retirementYear === input.asOfDate.getFullYear()
      ? planMonthsLeft(input.asOfDate)
      : MONTHS_PER_YEAR;
  const inRange = (m: number) => Number.isFinite(m) && m >= 0 && m <= most;
  if (!months.every(inRange))
    throw new Error(
      `Retirement-year work months must each be 0 to ${most}: ${months.join(", ")}`,
    );
  const paid = Object.keys(input.salaryByPerson ?? {});
  if (months.length > 1 && paid.length === 0)
    throw new Error(
      "Two earners' retirement-year work months need each one's pay (salaryByPerson)",
    );
  const unpaid = Object.keys(work).filter((id) => !paid.includes(id));
  if (paid.length > 0 && unpaid.length > 0)
    throw new Error(
      `Retirement-year work months name person ${unpaid.join(", ")}, who has no salaryByPerson pay`,
    );
}
