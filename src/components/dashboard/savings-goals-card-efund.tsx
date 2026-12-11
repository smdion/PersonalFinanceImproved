import { formatCurrency } from "@/lib/utils/format";
import {
  EFUND_NEED_TONE,
  efundNeedKind,
  efundNeededLabel,
} from "@/lib/config/display-labels/savings";

/** The emergency fund's row status on the savings goals card: no target
 *  with $0 essentials, else funded or the amount short. */
export function efundGoalStatus(needed: number | null): {
  kind: "shortfall" | "funded" | "no-target";
  needed?: number;
} {
  const need = efundNeedKind(needed);
  if (need === "short" && needed !== null) return { kind: "shortfall", needed };
  return { kind: need === "unset" ? "no-target" : "funded" };
}

/** What the emergency fund still needs, its surplus, or that it's funded. */
export function renderEfundNeeded(efund: { neededAfterRepay: number | null }) {
  const needed = efund.neededAfterRepay;
  const surplus = needed !== null && needed < -0.005 ? -needed : 0;
  return (
    <span className={EFUND_NEED_TONE[efundNeedKind(needed)]}>
      {surplus > 0
        ? `${formatCurrency(surplus)} surplus`
        : efundNeededLabel(needed)}
    </span>
  );
}
