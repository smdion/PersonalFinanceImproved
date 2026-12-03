/** Separation year and Rule of 55 eligibility for an employer plan. */
import { RULE_OF_55_AGE } from "@/lib/constants";

export type SeparationSource = "explicit" | "derived" | "active" | "no_data";

type SeparationResolution = {
  /** Year the person actually separated from this account's employer; null when still
   *  employed there or unknown. Never a planned future year: Rule of 55 needs a real one. */
  year: number | null;
  source: SeparationSource;
};

/**
 * Separation year for a 401k/403b "now": the user-set `separationDate`, else linked jobs'
 * `endDate`s already past at `currentDate`. A linked job with no or a future `endDate` is
 * `source: "active"` (still employed), not a data gap.
 */
export function resolveSeparationYear(input: {
  explicitSeparationYear: number | null;
  linkedJobs: { endDate: Date | null; isSpeculative: boolean }[];
  currentDate: Date;
}): SeparationResolution {
  if (input.explicitSeparationYear != null) {
    return { year: input.explicitSeparationYear, source: "explicit" };
  }
  // Include inactive jobs and links: a separated employer's job looks inactive,
  // and it's exactly the evidence Rule of 55 needs.
  const candidateJobs = input.linkedJobs.filter((j) => !j.isSpeculative);
  if (candidateJobs.length === 0) {
    return { year: null, source: "no_data" };
  }
  // getFullYear(): endDate is a date-only DB column parsed as local midnight
  // (parseLocalDateOnly, early-access-inputs.ts), so local time reads its year.
  const endedYears = candidateJobs
    .filter((j) => j.endDate != null && j.endDate <= input.currentDate)
    .map((j) => j.endDate!.getFullYear());
  if (endedYears.length === 0) {
    return { year: null, source: "active" };
  }
  return { year: Math.max(...endedYears), source: "derived" };
}

/** Rule of 55: separating from the plan's employer in or after the year the person
 *  turns 55 grants permanent penalty-free access to that plan, current job or not.
 *  Only meaningful once separation has happened (see resolveSeparationYear). */
export function isRuleOf55Eligible(
  separationYear: number,
  birthYear: number,
): boolean {
  return separationYear - birthYear >= RULE_OF_55_AGE;
}

/** The calendar year a still-employed owner leaves this plan's employer, for Rule of 55 and the
 *  RMD's still-working exception: the linked job's known end, capped at their retirement year.
 *  Null when neither is known: each rule then takes the year it asks about. */
export function projectedSeparationYear(
  now: {
    source: SeparationSource;
    knownFutureSeparationYear: number | null;
  } | null,
  ownerRetirementYear: number | undefined,
): number | null {
  if (now?.source !== "active") return null;
  const known = now.knownFutureSeparationYear;
  if (ownerRetirementYear === undefined) return known;
  return Math.min(known ?? ownerRetirementYear, ownerRetirementYear);
}
