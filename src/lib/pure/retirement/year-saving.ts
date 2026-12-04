/** What a plan year saves and when it goes in, read from the Projection's year rows. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";

/** What a plan year saves, employer money included: a working year's through the year (`yearly`,
 *  at its yearly rate), a split retirement year's work months' at its start (`atStart`; `split`).
 *  The other amount is 0; null: none saves. */
export function yearSaving(y: EngineYearProjection): {
  split: boolean;
  yearly: number;
  atStart: number;
} | null {
  if (y.phase === "accumulation")
    return {
      split: false,
      yearly: (y.totalEmployee + y.totalEmployer) / (y.proRateFraction || 1),
      atStart: 0,
    };
  if (y.workShare === undefined) return null;
  const saved = y.workContributions;
  return {
    split: true,
    yearly: 0,
    atStart: saved ? saved.employee + saved.employer : 0,
  };
}
