/** The group a contribution account is shown and totalled under. */
import {
  getDisplayConfig,
  hasOwnSubTypeDisplay,
  isKnownCategory,
  isOverflowTarget,
  isRetirementParent,
} from "@/lib/config/account-types";
import { UNNAMED_BROKERAGE_LABEL } from "@/lib/config/display-labels";
import type { PaycheckContributionRow } from "./paycheck-contribution-row";
import type { ContributionAccountRow } from "./contribution-account-row";
import { roundToCents } from "@/lib/utils/math";
import {
  computeViewAwareAccountMetrics,
  type AccountViewMetrics,
} from "./view-metrics";
import type { ViewMode } from "./view-mode";

type GroupRow = Pick<
  PaycheckContributionRow,
  "accountType" | "subType" | "label" | "parentCategory"
>;

/** A group holds one parent category's money: rows of the same label under
 *  the other parent are another group. */
export type ContributionGroup = {
  label: string;
  parentCategory: string;
  /** The key its colour and IRS limit are read by: a sub-type with its own
   *  display (espp), else the account type. */
  categoryKey: string;
  /** Label, parent and key together: rows share a group only when all match. */
  groupKey: string;
};

/** What one person's group adds up while its rows are read. */
export type ContributionGroupEntry = Omit<ContributionGroup, "groupKey"> & {
  employee: number;
  match: number;
  matchAvailable: number;
  trad: number;
  taxFree: number;
  afterTax: number;
  hsa: number;
  nonPayroll: number;
  payrollDeducted: number;
  isJoint: boolean;
  hasDiscountBar: boolean;
  employerMatchLabel: string;
  targetAnnual: number | null;
  allocationPriority: number;
  priorYearAmount: number;
  priorYearContributions: { id: number; amount: number }[];
  ytdContributions: number;
  ytdEmployerMatch: number;
  blendedEmployee: number;
  blendedMatch: number;
  ytdDataStale: boolean;
  performanceAccountIds: Set<number>;
  /** Sum of this account's percent-of-pay elections; null once any of its contributions is a fixed amount. */
  electedPercent: number | null;
  /** What the bonus check takes for it (bonusCheckContribution). */
  bonus: number;
  fullMatchShareOfPay: number | null;
};

/** One person's groups, by groupKey. */
export function newCategoryMap() {
  return { categoryMap: new Map<string, ContributionGroupEntry>() };
}

/** The sums a group's views are built from. */
export type ViewSums = Pick<
  ContributionGroupEntry,
  | "employee"
  | "match"
  | "bonus"
  | "blendedEmployee"
  | "blendedMatch"
  | "ytdContributions"
  | "ytdEmployerMatch"
  | "priorYearAmount"
  | "priorYearContributions"
>;

/** One person's groups of one type key, added up: the IRS limit and its
 *  room are the type's, however many groups (one per parent) it shows as. */
export function typeSums(
  categoryMap: Map<string, ContributionGroupEntry>,
  categoryKey: string,
): ViewSums {
  const sums: ViewSums = {
    employee: 0,
    match: 0,
    bonus: 0,
    blendedEmployee: 0,
    blendedMatch: 0,
    ytdContributions: 0,
    ytdEmployerMatch: 0,
    priorYearAmount: 0,
    priorYearContributions: [],
  };
  for (const d of categoryMap.values()) {
    if (d.categoryKey !== categoryKey) continue;
    sums.employee += d.employee;
    sums.match += d.match;
    sums.bonus += d.bonus;
    sums.blendedEmployee += d.blendedEmployee;
    sums.blendedMatch += d.blendedMatch;
    sums.ytdContributions += d.ytdContributions;
    sums.ytdEmployerMatch += d.ytdEmployerMatch;
    sums.priorYearAmount += d.priorYearAmount;
    sums.priorYearContributions.push(...d.priorYearContributions);
  }
  return sums;
}

/** Others' money on the person's limit (the other spouse's on a shared family HSA), as the cap
 *  pass holds it (`cap.othersShare`), read off their own rows. 0 when none of them is capped. */
export function othersOnLimit(
  rows: readonly Pick<ContributionAccountRow, "ownership" | "cap">[],
): number {
  const cap = rows.find((r) => r.ownership !== "joint" && r.cap)?.cap;
  return cap ? cap.othersShare : 0;
}

/** The projected, Year-End and year-to-date views of a group's (or a type's) sums. `others`:
 *  money of others that counts toward the limit in every view; only a type's room reads it. */
export function groupViews(
  sums: ViewSums,
  limit: number,
  salary: number,
  matchCountsTowardLimit: boolean,
  others = 0,
): Record<ViewMode, AccountViewMetrics> {
  return computeViewAwareAccountMetrics({
    projected: {
      employeeContrib:
        roundToCents(sums.employee) + roundToCents(sums.bonus) + others,
      employerMatch: roundToCents(sums.match),
    },
    blended: {
      employeeContrib: roundToCents(sums.blendedEmployee) + others,
      employerMatch: roundToCents(sums.blendedMatch),
    },
    ytdActual:
      sums.ytdContributions > 0 || sums.ytdEmployerMatch > 0
        ? {
            contributions: sums.ytdContributions + others,
            employerMatch: sums.ytdEmployerMatch,
          }
        : null,
    limit,
    salary,
    matchCountsTowardLimit,
  });
}

/** A group's own figures, with its type's limit share and room. */
export function withTypeRoom(
  own: Record<ViewMode, AccountViewMetrics>,
  type: Record<ViewMode, AccountViewMetrics>,
): Record<ViewMode, AccountViewMetrics> {
  const view = (mode: ViewMode): AccountViewMetrics => ({
    ...own[mode],
    fundingPct: type[mode].fundingPct,
    fundingMissing: type[mode].fundingMissing,
    pctOfSalaryToMax: type[mode].pctOfSalaryToMax,
  });
  return {
    projected: view("projected"),
    blended: view("blended"),
    ytd: view("ytd"),
  };
}

export function contributionGroup(
  row: GroupRow,
  linkedAccountLabel: string | null | undefined,
): ContributionGroup {
  const ownSubType = hasOwnSubTypeDisplay(row.accountType, row.subType);
  const label = groupLabel(row, linkedAccountLabel, ownSubType);
  const categoryKey =
    ownSubType && row.subType ? row.subType.toLowerCase() : row.accountType;
  return {
    label,
    parentCategory: row.parentCategory,
    categoryKey,
    groupKey: JSON.stringify([row.parentCategory, label, categoryKey]),
  };
}

/** The name shown beside an overflow account's type: its sub-type's own
 *  label, else its label, else its sub-type; null when it has neither. */
export function contributionSubTypeLabel(
  row: Pick<GroupRow, "accountType" | "subType" | "label">,
): string | null {
  if (!isOverflowType(row.accountType) || !(row.subType || row.label))
    return null;
  return hasOwnSubTypeDisplay(row.accountType, row.subType)
    ? getDisplayConfig(row.accountType, row.subType).displayLabel
    : (row.label ?? row.subType);
}

/** Its type's label (a sub-type's own first, as ESPP). An overflow type takes
 *  the linked account's name, then "<label> Brokerage", then a brokerage of
 *  its own stored parent category. */
function groupLabel(
  row: GroupRow,
  linkedAccountLabel: string | null | undefined,
  ownSubType: boolean,
): string {
  const display = getDisplayConfig(row.accountType, row.subType);
  if (!isOverflowType(row.accountType) || ownSubType)
    return display.displayLabel;
  if (linkedAccountLabel) return linkedAccountLabel;
  if (row.label) return `${row.label} Brokerage`;
  return isRetirementParent(row.parentCategory)
    ? UNNAMED_BROKERAGE_LABEL.retirement
    : UNNAMED_BROKERAGE_LABEL.portfolio;
}

/** A stored type this version doesn't know absorbs no overflow. */
function isOverflowType(accountType: string): boolean {
  return isKnownCategory(accountType) && isOverflowTarget(accountType);
}
