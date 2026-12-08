import { trpc, type RouterInputs } from "@/lib/trpc";
import { SIMULATION_NOT_CONFIGURED_MESSAGE } from "@/lib/pure/simulation/not-configured";
import type { YearReturnRangesMissing } from "@/lib/pure/simulation/year-return-range";
import { NO_PRIMARY_PERSON_RANGE_MESSAGE } from "@/lib/config/display-labels";

const MISSING_MESSAGE: Record<YearReturnRangesMissing, string> = {
  ...SIMULATION_NOT_CONFIGURED_MESSAGE,
  no_primary_person: NO_PRIMARY_PERSON_RANGE_MESSAGE,
};

/** What the Simulation expects of one year's return, for the years shown: each year's range,
 *  and the reason there is none when the Simulation can't give one. */
export function useYearReturnRanges(
  preset: RouterInputs["investments"]["computeYearReturnRanges"]["preset"],
  years: number[],
) {
  const { data } = trpc.investments.computeYearReturnRanges.useQuery(
    { preset, years },
    { enabled: years.length > 0 },
  );
  return {
    presetLabel: data?.presetLabel ?? null,
    missingReason: data?.notConfigured
      ? MISSING_MESSAGE[data.notConfigured]
      : null,
    rangeOf: (year: number) =>
      data?.ranges.find((r) => r.year === year) ?? null,
  };
}
