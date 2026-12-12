// Why a push to the budget app left an item out, and its wording in the push
// preview and the toast. Components import from here — never define local label maps.
import { AMOUNT_UNKNOWN_STATUSES } from "./contribution-resolution-labels";
import { NO_PAY_THIS_YEAR } from "./display-labels/no-pay";

/** Why a push sends no amount for an item (never $0 in its place), in the order
 *  the notes list them: its saved amount isn't a number, it has none for the
 *  column, or its linked amount is unknown (AMOUNT_UNKNOWN_STATUSES; FALLBACKS). */
export const PUSH_SKIP_REASONS = [
  "unreadable",
  "missing",
  ...AMOUNT_UNKNOWN_STATUSES,
] as const;
export type PushSkipReason = (typeof PUSH_SKIP_REASONS)[number];

/** Each reason's wording. */
export const PUSH_SKIP_WHY: Record<PushSkipReason, string> = {
  unreadable: "saved amount isn't a number",
  missing: "no saved amount for this column",
  unreadable_in_profile:
    "the Contribution Profile in use saves an amount this version can't read",
  no_pay_period: `its contribution account has ${NO_PAY_THIS_YEAR}`,
};
