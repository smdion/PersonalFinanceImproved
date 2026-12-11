// Savings labels: what the emergency fund still needs against its target, and
// the brokerage goals' help text.
import { formatCurrency } from "@/lib/utils/format";

export type EfundNeedKind = "unset" | "funded" | "short";

/** The emergency fund against its target: "unset" with $0 essentials (no
 *  target), "funded" at or past it to the cent, else "short". */
export function efundNeedKind(needed: number | null): EfundNeedKind {
  if (needed === null) return "unset";
  return needed <= 0.005 ? "funded" : "short";
}

/** The text colour of each kind. */
export const EFUND_NEED_TONE: Record<EfundNeedKind, string> = {
  unset: "text-muted",
  funded: "text-green-600",
  short: "text-red-600",
};

/** What the emergency fund still needs, as every savings card words it;
 *  `remaining` puts "remaining" after an amount. */
export function efundNeededLabel(
  needed: number | null,
  remaining = false,
): string {
  if (needed === null) return "Set essential expenses";
  if (efundNeedKind(needed) === "funded") return "Fully funded";
  return `${formatCurrency(needed)}${remaining ? " remaining" : ""}`;
}

/** HelpTip for a brokerage goal's Withdrawal: the sale is its target plus
 *  the sale's capital-gains tax (`saleForNet`). */
export const BROKERAGE_GOAL_WITHDRAWAL_HELP =
  "The goal's target plus the capital gains tax on the sale, so the goal gets its full target after tax. Less when the brokerage holds less.";
