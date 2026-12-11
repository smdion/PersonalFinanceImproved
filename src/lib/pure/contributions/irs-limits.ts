/** IRS contribution limit resolution, pure: no DB or I/O. */
import type { AccountCategory } from "@/lib/config/account-types";
import {
  getAccountTypeConfig,
  categoriesWithIrsLimit,
  getLimitGroup,
  isPayrollFicaExemptCategory,
} from "@/lib/config/account-types";
import { HSA_FAMILY_COVERAGE } from "@/lib/config/enum-values";
import { requireLimit } from "@/lib/pure/tax/tax-limits";
import { limitAge } from "@/lib/pure/household/age";
import { sumBy } from "@/lib/utils/math";

/** The limit row an account's base IRS limit comes from: the coverage
 *  variant (family HSA) when it applies, else the base key. */
export function irsLimitBaseKey(
  keys: { base: string; coverageVariant?: string | null },
  hsaCoverageType: string | null,
): string {
  return keys.coverageVariant && hsaCoverageType === HSA_FAMILY_COVERAGE
    ? keys.coverageVariant
    : keys.base;
}

/** The limit rows an account type's limit needs at an age: the base, then the catch-up the age
 *  adds. Empty for a type with no IRS limit. */
function limitKeysAtAge(
  accountType: string,
  age: number,
  hsaCoverageType: string | null,
): string[] {
  if (!categoriesWithIrsLimit().includes(accountType as AccountCategory))
    return [];
  const cfg = getAccountTypeConfig(accountType as AccountCategory);
  const keys = cfg.irsLimitKeys;
  if (!keys) return [];
  const range = cfg.superCatchupAgeRange;
  const catchup =
    range && age >= range[0] && age <= range[1]
      ? keys.superCatchup
      : cfg.catchupAge !== null && age >= cfg.catchupAge
        ? keys.catchup
        : undefined;
  const base = irsLimitBaseKey(keys, hsaCoverageType);
  return catchup ? [base, catchup] : [base];
}

/**
 * resolveIrsLimit, or null when the year's tax data lacks a limit row it needs (the base, or the
 * age's catch-up): the absent state every calculation reads, never a $0 limit.
 */
export function irsLimitOrNull(
  accountType: string,
  age: number,
  hsaCoverageType: string | null,
  limitsRecord: Record<string, number>,
): number | null {
  const keys = limitKeysAtAge(accountType, age, hsaCoverageType);
  if (keys.length === 0) return null;
  if (keys.some((key) => limitsRecord[key] === undefined)) return null;
  return sumBy(keys, (key) => limitsRecord[key]!);
}

/**
 * The IRS limit for an account type with its coverage variant and the age's catch-up; 0 for a type
 * with no limit. Read only by the Contributions page's and Advice's limit figures, where a missing
 * catch-up still reads as none (FALLBACKS); every calculation reads irsLimitOrNull.
 */
export function resolveIrsLimit(
  accountType: string,
  age: number,
  hsaCoverageType: string | null,
  limitsRecord: Record<string, number>,
): number {
  const [base, catchup] = limitKeysAtAge(accountType, age, hsaCoverageType);
  if (base === undefined) return 0;
  const catchupAmount = catchup ? (limitsRecord[catchup] ?? 0) : 0;
  return requireLimit(limitsRecord, base) + catchupAmount;
}

/**
 * A tax year's limits and the person's age at Dec 31 of `year`, the year being priced (catch-up),
 * for FICA-exempt caps. Age null when unknown: the cap then can't be sized, never guessed at 0.
 */
export function ficaCapContext(
  limits: Record<string, number>,
  dateOfBirth: string | null,
  year: number,
): { limits: Record<string, number>; ageAtYearEnd: number | null } {
  return {
    limits,
    ageAtYearEnd: dateOfBirth === null ? null : limitAge(dateOfBirth, year),
  };
}

/**
 * Yearly cap on payroll contributions that aren't FICA wages (`payrollFicaExempt`, e.g. §125
 * HSA): the IRS limit for coverage and age less employer money. `null` = FICA wages;
 * Infinity when coverage or the limit is unknown. Paycheck and annual tax share this rule.
 */
export function payrollFicaExemptCap(
  accountType: string,
  ageAtYearEnd: number | null,
  hsaCoverageType: string | null,
  limitsRecord: Record<string, number>,
  employerAnnual: number,
): number | null {
  if (!isPayrollFicaExemptCategory(accountType)) return null;
  const keys = getAccountTypeConfig(
    accountType as AccountCategory,
  ).irsLimitKeys;
  if (!keys || ageAtYearEnd === null) return Infinity;
  if (keys.coverageVariant && hsaCoverageType === null) return Infinity;
  const limit = irsLimitOrNull(
    accountType,
    ageAtYearEnd,
    hsaCoverageType,
    limitsRecord,
  );
  return limit === null ? Infinity : Math.max(0, limit - employerAnnual);
}

/**
 * The prior year's IRS limit for an account type that takes prior-year money, else 0. `age` is
 * this tax year's Dec 31 age (`limitAge`), so last year's is one less. Null when the prior year's
 * tax data lacks a limit row it needs: the room is unknown, never $0.
 */
export function resolvePriorYearLimit(
  accountType: string,
  age: number,
  hsaCoverageType: string | null,
  priorYearLimitsRecord: Record<string, number>,
): number | null {
  if (!categoriesWithIrsLimit().includes(accountType as AccountCategory))
    return 0;
  const cfg = getAccountTypeConfig(accountType as AccountCategory);
  if (!cfg.supportsPriorYearContrib || !cfg.irsLimitKeys) return 0;
  return irsLimitOrNull(
    accountType,
    age - 1,
    hsaCoverageType,
    priorYearLimitsRecord,
  );
}

/** Minimal shape for a contribution account used in sibling total computation. */
type SiblingContribution = {
  accountType: string;
  annualContribution: number;
  employerMatch: number;
};

/**
 * Compute the total annual contributions from sibling accounts in the same IRS limit group,
 * optionally including employer match when the account type counts it toward the limit.
 */
export function computeSiblingTotal(
  contribs: SiblingContribution[],
  currentIndex: number,
  matchCountsTowardLimit: boolean,
): number {
  const currentType = contribs[currentIndex]!.accountType;
  const group = getLimitGroup(currentType as AccountCategory);
  if (!group) return 0;

  let total = 0;
  for (let j = 0; j < contribs.length; j++) {
    if (j === currentIndex) continue;
    if (getLimitGroup(contribs[j]!.accountType as AccountCategory) !== group)
      continue;
    total += contribs[j]!.annualContribution;
    if (matchCountsTowardLimit) {
      total += contribs[j]!.employerMatch;
    }
  }
  return total;
}

/**
 * Determine if a prior-year contribution amount is eligible to be applied.
 * Requires: in the IRS prior-year window, account type supports it, and amount > 0.
 */
export function isEligibleForPriorYear(
  inPriorYearWindow: boolean,
  accountType: string,
  priorYearAmount: number,
): boolean {
  if (!inPriorYearWindow || priorYearAmount <= 0) return false;
  if (!categoriesWithIrsLimit().includes(accountType as AccountCategory))
    return false;
  const cfg = getAccountTypeConfig(accountType as AccountCategory);
  return cfg.supportsPriorYearContrib === true;
}
