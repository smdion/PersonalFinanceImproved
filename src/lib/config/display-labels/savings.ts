// Savings labels: what the emergency fund still needs against its target.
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
