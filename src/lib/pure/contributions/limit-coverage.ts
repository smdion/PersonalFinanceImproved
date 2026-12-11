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
import { limitAge } from "@/lib/pure/household/age";
import { roundToCents, sumBy } from "@/lib/utils/math";
import { toNumber } from "@/lib/utils/numbers";
import type { CapContext, CapRow } from "./contribution-caps.types";
import { irsLimitBaseKey, resolvePriorYearLimit } from "./irs-limits";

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

/** The household as the prior year's room reads it: the cap's rows with their stored prior-year
 *  money, that tax year, its limits, and the people (each one's catch-up). */
export type PriorYearHousehold = Omit<CoverageHousehold, "rows"> & {
  rows: readonly (CoverageRow & {
    priorYearContribAmount: string;
    priorYearContribYear: number | null;
  })[];
  priorYear: {
    year: number;
    limits: Record<string, number>;
    people: readonly { id: number; dateOfBirth: string }[];
  };
};

/** Others' prior-year money held against a person's prior-year limit: each other spouse's past
 *  their own catch-up under a family limit both share (the cap's othersShare, for that year).
 *  Null when a spouse's limit lacks a row it needs: the room is unknown. */
export function othersPriorYear(
  accountType: string,
  household: PriorYearHousehold,
): number | null {
  const type = categoriesWithIrsLimit().find((c) => c === accountType);
  const { rows, filingStatus, personId, priorYear } = household;
  if (!type || !limitCoverage(type, filingStatus, rows).sharedFamily) return 0;
  const keys = getAccountTypeConfig(type).irsLimitKeys;
  const base = keys
    ? priorYear.limits[irsLimitBaseKey(keys, HSA_FAMILY_COVERAGE)]
    : undefined;
  const group = getLimitGroup(type);
  let others = 0;
  for (const p of priorYear.people) {
    if (p.id === personId) continue;
    const money = sumBy(
      rows.filter(
        (r) =>
          r.personId === p.id &&
          getLimitGroup(r.accountType) === group &&
          r.priorYearContribYear === priorYear.year,
      ),
      (r) => toNumber(r.priorYearContribAmount),
    );
    if (money === 0) continue;
    const limit = resolvePriorYearLimit(
      type,
      limitAge(p.dateOfBirth, priorYear.year + 1),
      HSA_FAMILY_COVERAGE,
      priorYear.limits,
    );
    if (limit === null || base === undefined) return null;
    others += Math.max(0, money - (limit - base));
  }
  return roundToCents(others);
}
