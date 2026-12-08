import { confirm } from "@/components/ui/confirm-dialog";
import { nonMedicalPenaltyRate } from "@/lib/config/account-types";
import { EARLY_WITHDRAWAL_PENALTY_RATE } from "@/lib/constants";
import { formatPercent } from "@/lib/utils/format";
import type { PortfolioSub } from "./contribution-accounts-types";

/** Whether an account is joint, read from its parts: every part is joint (no person owns it).
 *  With no parts, the account's stored ownership type. */
export function partsAreJoint(
  parts: Pick<PortfolioSub, "ownerPersonId">[],
  storedOwnershipType: string,
): boolean {
  return parts.length > 0
    ? parts.every((part) => part.ownerPersonId == null)
    : storedOwnershipType === "joint";
}

/** Whether the allow-early-withdrawal-penalty change goes ahead: switching it off always does,
 *  switching it on only when the user confirms. */
export async function penaltyAllowed(
  accountType: string,
  checked: boolean,
): Promise<boolean> {
  if (!checked) return true;
  const rate = formatPercent(
    nonMedicalPenaltyRate(accountType) ?? EARLY_WITHDRAWAL_PENALTY_RATE,
    0,
  );
  return confirm(
    `Allow the retirement projection to draw from this account even when it's early-withdrawal penalty-exposed? The projection will pay the ${rate} penalty on any exposed dollars it draws here. The household still avoids the penalty on every other account.`,
  );
}
