/** What a contribution account save refuses, read over the row the save leaves. */
import {
  getAccountTypeConfig,
  type AccountCategory,
} from "@/lib/config/account-types";
import {
  JOINT_PAYROLL_REFUSED,
  JOINT_PERCENT_REFUSED,
  OWNERSHIP_REFUSED,
} from "@/lib/config/display-labels";
import type {
  AccountOwnership,
  EmployerMatchType,
} from "@/lib/config/enum-values";
import { isJointPayrollRow, isJointPercentRow } from "./row-pay";

/** A contribution account as a save leaves it: a new one's fields, or an edit's sent fields over
 *  the stored row. */
export type SavedAccountShape = {
  ownership: AccountOwnership;
  personId: number | null;
  accountType: AccountCategory;
  jobId: number | null;
  employerMatchType: EmployerMatchType;
  isPayrollDeducted?: boolean | null;
};

/** Why the save is refused, or null. A joint account has no person (reads take a null personId as
 *  joint); an IRS limit is per person, so a type with one needs an owner; a joint account with no
 *  job takes neither a percent match (isJointPercentRow) nor Payroll Deduction (isJointPayrollRow). */
export function savedAccountRefusal(row: SavedAccountShape): string | null {
  const joint = row.ownership === "joint";
  if (joint !== (row.personId === null)) return OWNERSHIP_REFUSED.personId;
  if (joint && getAccountTypeConfig(row.accountType).hasIrsLimit)
    return OWNERSHIP_REFUSED.limitedType;
  if (isJointPercentRow(row)) return JOINT_PERCENT_REFUSED.match;
  if (isJointPayrollRow(row)) return JOINT_PAYROLL_REFUSED;
  return null;
}
