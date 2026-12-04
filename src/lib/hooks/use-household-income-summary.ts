"use client";

/**
 * The Household Income card's paycheck summary (effective profiles, the as-of tax year); other
 * readers go through here to share one request. A tax year picked on the Paycheck page is a
 * Paycheck/Taxes what-if: only the Taxes page reads it (`useTaxesPageSummary`).
 */
import { trpc } from "@/lib/trpc";
import { usePersistedSetting } from "@/lib/hooks/use-persisted-setting";
import { useEffectiveSalaryProfileId } from "@/lib/hooks/use-effective-salary-profile-id";
import { useEffectiveContributionProfileId } from "@/lib/hooks/use-effective-contrib-profile-id";
import { SK_PAYCHECK_TAX_YEAR } from "@/lib/constants/settings-keys";

function usePaycheckSummary(taxYearOverride: number | null) {
  // Independent axes, each the active setting.
  const { queryInput: salaryProfileInput } = useEffectiveSalaryProfileId();
  const { contributionProfileId, queryInput: contributionProfileInput } =
    useEffectiveContributionProfileId();
  const queryInput = {
    ...contributionProfileInput,
    ...salaryProfileInput,
    ...(taxYearOverride != null ? { taxYearOverride } : {}),
  };
  const query = trpc.paycheck.computeSummary.useQuery(
    Object.keys(queryInput).length > 0 ? queryInput : undefined,
  );
  return { ...query, contributionProfileId };
}

/** A paycheck summary query, as each hook here returns it. */
export type PaycheckSummaryQuery = ReturnType<typeof usePaycheckSummary>;

export function useHouseholdIncomeSummary() {
  return usePaycheckSummary(null);
}

/** The Taxes page's summary: the Paycheck page's picked tax year, else the as-of year. */
export function useTaxesPageSummary() {
  const [taxYearSetting] = usePersistedSetting<number | null>(
    SK_PAYCHECK_TAX_YEAR,
    null,
  );
  return usePaycheckSummary(taxYearSetting);
}
