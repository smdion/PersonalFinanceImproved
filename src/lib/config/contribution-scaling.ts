/** How a dollar contribution row's yearly amount grows in the projection: its performance
 *  account's `contributionScaling`. A percent-of-pay row always follows its pay. */
import {
  CONTRIBUTION_SCALING_VALUES,
  type ContributionScaling,
} from "./enum-values";

/** `account_type`: the account type decides (`fixedContribScalesWithSalary`: with pay, else
 *  with IRS limits). `irs_limits`: with IRS limits. `none`: the same dollars every year. */
export type ScalingGrowth = "account_type" | "irs_limits" | "none";

const CONTRIBUTION_SCALING_GROWTH: Record<ContributionScaling, ScalingGrowth> =
  {
    scales_with_salary: "account_type",
    fixed_amount: "irs_limits",
    fixed_dollars: "none",
  };

/** Each value's label, in the order the account's scaling select lists them. */
export const CONTRIBUTION_SCALING_LABELS: Record<ContributionScaling, string> =
  {
    scales_with_salary: "Scales with salary",
    fixed_amount: "Grows with limits",
    fixed_dollars: "Fixed dollars",
  };

/** The growth of a row's stored scaling. Absent, or a value this version doesn't know (a
 *  downgrade), reads as the column's default, `scales_with_salary`. */
export function scalingGrowth(stored: string | undefined): ScalingGrowth {
  const known =
    CONTRIBUTION_SCALING_VALUES.find((v) => v === stored) ??
    "scales_with_salary";
  return CONTRIBUTION_SCALING_GROWTH[known];
}
