/**
 * Budget spending that ends on a date (a loan paid off), as a share of the phase's budget so it
 * needs no inflation record. A typed budget override for a year is never trimmed by an ending.
 */
import type { ExpenseEnding } from "./types/projection-result";

type Phase = "accumulation" | "decumulation";

/** What's left of the phase's budget in `year`, 0 to 1: the share a yearly
 *  figure built from the whole budget keeps, as the engine's own spending does. */
export function budgetShareLeft(
  endings: readonly ExpenseEnding[] | undefined,
  phase: Phase,
  year: number,
): number {
  const ended = (endings ?? [])
    .filter((e) => e.year <= year)
    .reduce((t, e) => t + e[phase], 0);
  return Math.max(0, 1 - ended);
}

/** The factor taking last year's expenses to this year's. On the year a
 *  phase's budget is first seeded, everything already ended comes off. */
export function expenseEndingFactor(args: {
  endings: readonly ExpenseEnding[] | undefined;
  phase: Phase;
  year: number;
  seeded: boolean;
}): number {
  const { endings, phase, year, seeded } = args;
  if (!endings || endings.length === 0) return 1;
  const now = budgetShareLeft(endings, phase, year);
  if (seeded) return now;
  const before = budgetShareLeft(endings, phase, year - 1);
  return before > 0 ? now / before : 0;
}
