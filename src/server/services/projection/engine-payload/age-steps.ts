import {
  capEffectiveContribs,
  type CappedRowFields,
  type CapPassContext,
  type CapPassRow,
} from "@/lib/pure/contributions/cap-pass";
import { buildProfileContribData } from "@/lib/pure/contributions/profile-contrib-data";
import type { ProfileSwitch } from "@/lib/pure/engine/types";
import { sumBy, safeDivide } from "@/lib/utils/math";
import { FALLBACK_CONTRIBUTION_RATE } from "@/lib/constants";
import { retirementContributions } from "@/lib/pure/contributions/retirement-contributions";

/**
 * A profile's rows capped at the IRS limits at each year's ages, `fromYear` through `lastYear`:
 * the first year, then each year whose ages cap them differently. Limits and pay stay today's;
 * the engine grows both and caps the growth itself (capSpecs).
 */
export function capAgeSteps<R extends CapPassRow>(
  rows: readonly R[],
  ctx: CapPassContext,
  fromYear: number,
  lastYear: number,
): { year: number; capped: (R & CappedRowFields)[] }[] {
  const steps: { year: number; capped: (R & CappedRowFields)[] }[] = [];
  let previous: string | null = null;
  for (let year = fromYear; previous === null || year <= lastYear; year++) {
    const capped = capEffectiveContribs(rows, { ...ctx, taxYear: year });
    const cut = JSON.stringify(capped.map((c) => c.cappedValue ?? null));
    if (cut === previous) continue;
    previous = cut;
    steps.push({ year, capped });
  }
  return steps;
}

/** The engine's switch to a profile's capped rows from `year`: its specs,
 *  match and retirement contribution rate on that profile's pay. */
export function profileSwitchFrom(
  year: number,
  capped: Parameters<typeof buildProfileContribData>[0],
  resolved: {
    activeJobs: Parameters<typeof buildProfileContribData>[1];
    jobSalaries: Parameters<typeof buildProfileContribData>[2] &
      readonly { totalComp: number }[];
  },
  profileContribCtx: Parameters<typeof buildProfileContribData>[3],
): ProfileSwitch {
  const data = buildProfileContribData(
    capped,
    resolved.activeJobs,
    resolved.jobSalaries,
    profileContribCtx,
  );

  // Compute per-profile contribution rate ceiling (retirement
  // contributions only — see retirementContributions)
  const switchedTotalComp = sumBy(resolved.jobSalaries, (js) => js.totalComp);
  const switchedContribRate = safeDivide(
    retirementContributions(data.contributionSpecs),
    switchedTotalComp,
    0,
  );

  // Rate ceiling for the switched profile: the real ratio when comp and
  // contribs > 0; 0 when comp > 0 but contribs = 0 (an intentionally zero
  // profile); the fallback only when comp is missing.
  const rateForSwitch =
    switchedContribRate > 0
      ? switchedContribRate
      : switchedTotalComp > 0
        ? 0
        : FALLBACK_CONTRIBUTION_RATE;

  return {
    year,
    contributionSpecs: data.contributionSpecs,
    employerMatchRateByCategory: data.employerMatchRateByCategory,
    baseYearContributions: data.baseYearContributions,
    baseYearEmployerMatch: data.baseYearEmployerMatch,
    employerMatchByParentCat: data.employerMatchByParentCat,
    contributionRate: rateForSwitch,
    retirementOnly: data.retirementOnly,
  };
}

/** A profile's age steps as of `year`: the latest step by then, moved to
 *  start at `year` (undefined before the first). */
export function ageStepAt(
  steps: readonly ProfileSwitch[],
  year: number,
): ProfileSwitch | undefined {
  const step = steps.filter((s) => s.year <= year).at(-1);
  return step ? { ...step, year } : undefined;
}
