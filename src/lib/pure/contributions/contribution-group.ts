/** The group a contribution account is shown and totalled under. */
import {
  getDisplayConfig,
  hasOwnSubTypeDisplay,
  isKnownCategory,
  isOverflowTarget,
} from "@/lib/config/account-types";
import type { PaycheckContributionRow } from "./paycheck-contribution-row";

type GroupRow = Pick<
  PaycheckContributionRow,
  "accountType" | "subType" | "label" | "parentCategory"
>;

/** What one person's group adds up while its rows are read. */
export type ContributionGroupEntry = {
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
  parentCategory: string;
  hasDiscountBar: boolean;
  employerMatchLabel: string;
  categoryKey: string;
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

/** One person's groups, by their display label. */
export function newCategoryMap() {
  return { categoryMap: new Map<string, ContributionGroupEntry>() };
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

/** A stored type this version doesn't know absorbs no overflow. */
function isOverflowType(accountType: string): boolean {
  return isKnownCategory(accountType) && isOverflowTarget(accountType);
}
