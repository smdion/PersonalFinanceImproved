import type { OtherLiabilities } from "./other-liabilities";

/** The parts of other liabilities every screen shows: typed figure, debts list, mapped cards. */
export function otherLiabilityParts(liabilities: OtherLiabilities) {
  return {
    manual: liabilities.manual,
    itemized: liabilities.itemized,
    creditCardMapped: liabilities.creditCardMapped,
    creditCardMissing: liabilities.creditCardMissing,
  };
}
