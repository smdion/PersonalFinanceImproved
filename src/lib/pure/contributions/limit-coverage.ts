/** The HSA coverage an IRS limit reads: a person's own, and whether married spouses share one
 *  family limit (Pub 969). */
import {
  getAccountTypeConfig,
  type AccountCategory,
} from "@/lib/config/account-types";
import { HSA_FAMILY_COVERAGE } from "@/lib/config/enum-values";
import { MARRIED_FILING_STATUSES } from "@/lib/config/tax-params";

/** Family if any of the coverages is, else the first one given. */
export function combinedCoverage(
  coverages: readonly (string | null)[],
): string | null {
  if (coverages.includes(HSA_FAMILY_COVERAGE)) return HSA_FAMILY_COVERAGE;
  return coverages.find((c) => c !== null) ?? null;
}

export const includes = (list: readonly string[], s: string) =>
  list.includes(s);

/**
 * Whether a household limit with a coverage variant (HSA) is one shared limit: married with
 * either spouse on family coverage (Pub 969). Read by both the caps and Milestones.
 */
export function sharesHouseholdLimit(
  accountType: string,
  filingStatus: string,
  coverages: readonly (string | null)[],
): boolean {
  const cfg = getAccountTypeConfig(accountType as AccountCategory);
  return (
    cfg.isHouseholdLimit &&
    !!cfg.irsLimitKeys?.coverageVariant &&
    includes(MARRIED_FILING_STATUSES, filingStatus) &&
    coverages.includes(HSA_FAMILY_COVERAGE)
  );
}
