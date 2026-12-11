/**
 * `Perf-raise: <item> +N%, <reason>` lets one commit slow the engine past the paired gate's 10%.
 * check-commit checks the format; check:engine-cpu reads the largest N in the commit range it
 * compares (raiseInRange), both through check-commit's trailer reader.
 */
export const PERF_RAISE = "Perf-raise";
export const PERF_RAISE_FORM = `${PERF_RAISE}: <item> +N%, <reason>`;

export type PerfRaise = { item: string; percent: number; reason: string };

const FORM = /^([A-Za-z]+\d[\w.-]*) \+(\d+(?:\.\d+)?)%, (\S.*)$/;

export function readPerfRaise(value: string): PerfRaise | undefined {
  const [, item, percent, reason] = FORM.exec(value) ?? [];
  if (!item || !percent || !reason) return undefined;
  return { item, percent: Number(percent), reason };
}

/** Warnings for one commit's trailer values: the form, and at most one. */
export function perfRaiseProblems(values: string[]): string[] {
  const problems = values
    .filter((value) => !readPerfRaise(value))
    .map((value) => `${PERF_RAISE}: needs "${PERF_RAISE_FORM}": "${value}"`);
  if (values.length > 1)
    problems.push(`${PERF_RAISE}: one per commit, found ${values.length}`);
  return problems;
}
