/** Who is at work in a projected year, and the pay left: pre-year setup's pay and the year's
 *  phase both read it. */
import type { ProjectionContext } from "./types";

type WorkContext = Pick<
  ProjectionContext,
  | "input"
  | "workingYearsByPerson"
  | "perPersonSalaryOverrides"
  | "hasPerPersonSalary"
>;

/** A year's pay once the people away are taken out (`payAtWork`). */
export type YearPay = {
  salary: number;
  byPerson: Map<number, number>;
  /** The people with working years who aren't at work this year. */
  away: number[];
  /** Everyone with pay is away (or the household's one earner): no pay to save from. */
  nobodyAtWork: boolean;
};

/** Whether a person is at work in `year`: inside their working years (none = always), or,
 *  outside them, their latest salary override from the as-of year to `year` is above $0. */
function atWork(ctx: WorkContext, personId: number, year: number): boolean {
  const w = ctx.workingYearsByPerson[personId];
  if (!w) return true;
  const inWindow = (y: number) =>
    (w.start === null || y >= w.start) && (w.end === null || y <= w.end);
  if (inWindow(year)) return true;
  const baseYear = ctx.input.asOfDate.getFullYear();
  for (let y = year; y >= baseYear && !inWindow(y); y--) {
    const own = ctx.perPersonSalaryOverrides.get(y)?.get(personId);
    if (own !== undefined) return own > 0;
  }
  return false;
}

/** `year`'s pay with the people away taken out: per person, each one's own; a household-run
 *  salary (one earner, not tracked per person) is $0 when anyone with working years is away. */
export function payAtWork(
  ctx: WorkContext,
  year: number,
  salary: number,
  salaryByPerson: ReadonlyMap<number, number>,
): YearPay {
  const byPerson = new Map(salaryByPerson);
  const away = Object.keys(ctx.workingYearsByPerson)
    .map(Number)
    .filter((id) => !atWork(ctx, id, year));
  if (away.length === 0) return { salary, byPerson, away, nobodyAtWork: false };
  if (!ctx.hasPerPersonSalary)
    return { salary: 0, byPerson, away, nobodyAtWork: true };
  let left = salary;
  for (const id of away) {
    left -= byPerson.get(id) ?? 0;
    if (byPerson.has(id)) byPerson.set(id, 0);
  }
  return {
    salary: Math.max(0, left),
    byPerson,
    away,
    nobodyAtWork: [...byPerson.keys()].every((id) => away.includes(id)),
  };
}
