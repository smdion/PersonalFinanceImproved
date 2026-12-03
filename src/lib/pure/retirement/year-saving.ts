/** What a plan year saves and when it goes in, read from the Projection's year rows. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";

/** What a plan year saves, employer money included, and when it goes in: a working year's
 *  through the year, a split retirement year's work months' at its start. Null: none saves. */
export function yearSaving(
  y: EngineYearProjection,
): { amount: number; credited: "throughYear" | "atStart" } | null {
  if (y.phase === "accumulation")
    return {
      amount: y.totalEmployee + y.totalEmployer,
      credited: "throughYear",
    };
  if (y.workShare === undefined) return null;
  const saved = y.workContributions;
  const amount = saved ? saved.employee + saved.employer : 0;
  return { amount, credited: "atStart" };
}
