/** The HSA coverage an IRS limit reads: a person's own, and whether married spouses share one
 *  family limit (Pub 969). */
import {
  categoriesWithIrsLimit,
  getAccountTypeConfig,
  getLimitGroup,
  type AccountCategory,
} from "@/lib/config/account-types";
import { HSA_FAMILY_COVERAGE } from "@/lib/config/enum-values";
import { MARRIED_FILING_STATUSES } from "@/lib/config/tax-params";
import type { CapContext, CapRow } from "./contribution-caps.types";

/** Family if any of the coverages is, else the first one given. */
export function combinedCoverage(
  coverages: readonly (string | null)[],
): string | null {
  if (coverages.includes(HSA_FAMILY_COVERAGE)) return HSA_FAMILY_COVERAGE;
  return coverages.find((c) => c !== null) ?? null;
}

const includes = (list: readonly string[], s: string) => list.includes(s);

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

/** A row as its limit's coverage reads it: whose it is (null = joint) and its stored coverage. */
export type CoverageRow = Pick<
  CapRow,
  "personId" | "accountType" | "hsaCoverageType"
>;

/**
 * The coverage `accountType`'s limit group reads from `rows` (others are skipped): each person's
 * own, the joint rows', and whether spouses share one family limit. `limitFor` is the coverage a
 * person's limit is sized at; joint rows (null) are held to a household sum, Family only if shared.
 */
export function limitCoverage(
  accountType: AccountCategory,
  filingStatus: string,
  rows: readonly CoverageRow[],
) {
  const group = getLimitGroup(accountType);
  const matters =
    !!getAccountTypeConfig(accountType).irsLimitKeys?.coverageVariant;
  const own = new Map<number, (string | null)[]>();
  const jointRows: (string | null)[] = [];
  for (const r of rows) {
    if (group === null || getLimitGroup(r.accountType) !== group) continue;
    const coverage = r.hsaCoverageType;
    if (r.personId === null) jointRows.push(coverage);
    else own.set(r.personId, [...(own.get(r.personId) ?? []), coverage]);
  }
  const byPerson = new Map(
    [...own].map(([pid, c]) => [pid, matters ? combinedCoverage(c) : null]),
  );
  const joint = matters ? combinedCoverage(jointRows) : null;
  const sharedFamily = sharesHouseholdLimit(accountType, filingStatus, [
    ...byPerson.values(),
    joint,
  ]);
  const limitFor = (personId: number | null) =>
    sharedFamily
      ? HSA_FAMILY_COVERAGE
      : personId === null
        ? null
        : (byPerson.get(personId) ?? null);
  return { matters, byPerson, joint, sharedFamily, limitFor };
}

/** The cap pass's rows (spouses' included) and filing status, and whose limit is asked for (null:
 *  a joint row's). */
export type CoverageHousehold = {
  rows: readonly CoverageRow[];
  filingStatus: CapContext["filingStatus"];
  personId: number | null;
};

/** The coverage a person's limit for `accountType` is sized at; null for a key with no IRS limit
 *  (a sub-type's display key). */
export function personLimitCoverage(
  accountType: string,
  household: CoverageHousehold,
): string | null {
  const type = categoriesWithIrsLimit().find((c) => c === accountType);
  if (!type) return null;
  const { rows, filingStatus, personId } = household;
  return limitCoverage(type, filingStatus, rows).limitFor(personId);
}
