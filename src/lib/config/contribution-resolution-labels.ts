// The budget's linked-item badge text and tooltip, per how its contribution resolved.
// Components import from here — never define local label maps.
import { NO_PAY_THIS_YEAR } from "./display-labels/no-pay";

/**
 * Why a linked budget item's contribution account resolved to $0 for a column:
 * a real zero or one of six "no value" causes. Computed only by
 * classifyContributionResolution (contributions/profile-fields.ts).
 */
export type ContributionResolutionStatus =
  | "ok"
  | "not_in_profile"
  | "unreadable_in_profile"
  | "inactive_in_profile"
  | "inactive_in_sandbox"
  | "no_pay_period"
  | "account_unavailable";

/** The statuses whose amount is unknown, not $0 by the data: the profile's amount
 *  can't be read, or the account has no pay to count this year. $0 in totals, never pushed. */
export const AMOUNT_UNKNOWN_STATUSES = [
  "unreadable_in_profile",
  "no_pay_period",
] as const satisfies readonly ContributionResolutionStatus[];
export type AmountUnknownStatus = (typeof AMOUNT_UNKNOWN_STATUSES)[number];

/** Whether a linked item's amount is unknown (AMOUNT_UNKNOWN_STATUSES). */
export function contributionAmountUnknown(
  status: ContributionResolutionStatus | undefined,
): status is AmountUnknownStatus {
  return AMOUNT_UNKNOWN_STATUSES.some((s) => s === status);
}

/** Budget "PC" badge text for a linked item, per how it resolved for the column viewed.
 *  "ok" keeps the plain "PC"; the others name the cause on the badge itself. */
export const CONTRIBUTION_RESOLUTION_LABELS: Record<
  ContributionResolutionStatus,
  string
> = {
  ok: "PC",
  not_in_profile: "Not Set",
  unreadable_in_profile: "Missing",
  inactive_in_profile: "Off",
  inactive_in_sandbox: "Off (What-If)",
  no_pay_period: "Incomplete",
  account_unavailable: "Unavailable",
};

export const CONTRIBUTION_RESOLUTION_TOOLTIPS: Record<
  ContributionResolutionStatus,
  string
> = {
  ok: "",
  not_in_profile:
    "The Contribution Profile in use has no value set for this account — $0 here, not a guessed amount.",
  unreadable_in_profile:
    "The Contribution Profile in use saves an amount for this account that this version of Ledgr can't read — $0 in totals, not a guessed amount. Update Ledgr, or set it again.",
  inactive_in_profile:
    "Turned off in the Contribution Profile in use — $0 here, not a guessed amount.",
  inactive_in_sandbox: "Turned off in What-If — $0 in this sandbox only.",
  no_pay_period: `Linked contribution account has ${NO_PAY_THIS_YEAR} — excluded from this total, not defaulted.`,
  account_unavailable:
    "Linked contribution account is inactive or was deleted.",
};
