/** A projected year's salary before anyone away is taken out (at-work.ts `payAtWork`): pre-year
 *  setup's pay reads it. */
import type { ProjectionContext } from "./types";

type SalaryContext = Pick<
  ProjectionContext,
  | "input"
  | "salaryGrowthRate"
  | "salaryOverrideMap"
  | "perPersonSalaryOverrides"
  | "hasPerPersonSalary"
>;

/** A salary: the household's, and each one's when it is tracked per person. */
export type Salary = { salary: number; byPerson: Map<number, number> };

/** The run's salary before year 0. */
export function startingSalary(
  ctx: Pick<ProjectionContext, "input" | "hasPerPersonSalary">,
): Salary {
  const byPerson = new Map<number, number>();
  if (ctx.hasPerPersonSalary)
    for (const [pid, salary] of Object.entries(ctx.input.salaryByPerson!))
      byPerson.set(Number(pid), salary);
  return { salary: ctx.input.currentSalary, byPerson };
}

/** A paid year's salary from the year before's: each one's override for the year, else, after
 *  year 0, their own raise (the household's when none; a cut too), capped and floored at $0. Per
 *  person, the household's is their sum. */
export function projectSalary(
  ctx: SalaryContext,
  prior: Readonly<Salary>,
  year: number,
  yearIndex: number,
): Salary {
  const { input, salaryGrowthRate } = ctx;
  const byPerson = new Map(prior.byPerson);
  if (ctx.hasPerPersonSalary) {
    const yearOverrides = ctx.perPersonSalaryOverrides.get(year);
    for (const [pid, prevSalary] of prior.byPerson) {
      const override = yearOverrides?.get(pid);
      if (override !== undefined) {
        byPerson.set(pid, Math.max(0, override));
        continue;
      }
      const rate = input.salaryGrowthRateByPerson?.[pid] ?? salaryGrowthRate;
      if (yearIndex > 0 && rate !== 0) {
        const grown = Math.max(0, prevSalary * (1 + rate));
        byPerson.set(
          pid,
          input.salaryCap !== null ? Math.min(grown, input.salaryCap) : grown,
        );
      }
    }
    let salary = 0;
    byPerson.forEach((own) => (salary += own));
    return { salary, byPerson };
  }
  const override = ctx.salaryOverrideMap.get(year);
  if (override !== undefined)
    return { salary: Math.max(0, override), byPerson };
  if (yearIndex === 0 || salaryGrowthRate === 0)
    return { salary: prior.salary, byPerson };
  const grown = Math.max(0, prior.salary * (1 + salaryGrowthRate));
  return {
    salary: input.salaryCap !== null ? Math.min(grown, input.salaryCap) : grown,
    byPerson,
  };
}
