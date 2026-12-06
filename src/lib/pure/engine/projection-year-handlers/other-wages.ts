/** A followed job's federally taxable other pay in a year's wages (`otherWagesByPerson`). */
import { roundToCents, sumBy } from "../../../utils/math";
import type { ProjectionInput } from "../types/projection-result";

type OtherWagesInput = Pick<
  ProjectionInput,
  "otherWagesByPerson" | "salaryByPerson" | "salaryPersonId" | "currentSalary"
>;

/** Whether the household tracks each earner's own pay: a `salaryByPerson` naming someone. An empty
 *  map is one salary for the household. */
export function hasPerPersonSalary(
  input: Pick<ProjectionInput, "salaryByPerson">,
): boolean {
  return Object.keys(input.salaryByPerson ?? {}).length > 0;
}

/** An earner's year-0 salary: their own (`salaryByPerson`), else the household's for
 *  `salaryPersonId`; undefined for anyone else. */
export function startingSalaryOf(
  input: Omit<OtherWagesInput, "otherWagesByPerson">,
  personId: number,
): number | undefined {
  if (hasPerPersonSalary(input)) return input.salaryByPerson?.[personId];
  return personId === input.salaryPersonId ? input.currentSalary : undefined;
}

/** One earner's other pay on `own`, their pay this year: year 0's amount as a share of their
 *  year-0 salary, so it grows with raises and stops with the pay. */
function otherPayOn(input: OtherWagesInput, id: number, own: number): number {
  const other = input.otherWagesByPerson?.[id];
  if (other === undefined) return 0;
  const start = startingSalaryOf(input, id);
  if (!start) throw new Error(`Person ${id} has other wages but no salary`);
  return roundToCents((other * own) / start);
}

/** The other pay on `pay` (each earner's pay this year, by person id): its `total`, and each
 *  earner's pay with it (`withOther`). Wages only: never a contribution base or take-home. */
export function otherWagesOn(
  input: OtherWagesInput,
  pay: Readonly<Record<number, number>> | undefined,
): { total: number; withOther: Record<number, number> | undefined } {
  if (!pay) return { total: 0, withOther: undefined };
  const parts = Object.entries(pay).map(
    ([id, own]) => [id, own, otherPayOn(input, Number(id), own)] as const,
  );
  return {
    total: sumBy(parts, ([, , other]) => other),
    withOther: Object.fromEntries(
      parts.map(([id, own, other]) => [id, own + other]),
    ),
  };
}
