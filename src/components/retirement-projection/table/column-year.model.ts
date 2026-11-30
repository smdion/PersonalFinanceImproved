/** A balance column's year in the projection table. */
import type { ColumnChangeInput } from "../types";

/** A balance column's year: its change, the money in, growth and money out
 *  that make it, and where it began. With no year before, the start is the
 *  balance less this year's flows. */
export function computeColumnChange({
  deflate,
  balance,
  year,
  prev,
  splitContribution,
  splitGrowth,
  splitWithdrawal,
}: ColumnChangeInput) {
  const deflatedBalance = deflate(balance, year);
  const deflatedPrev = prev ? deflate(prev.balance, prev.year) : 0;
  const displayContribution = deflate(splitContribution, year);
  const displayGrowth = deflate(splitGrowth, year);
  const displayWithdrawal = deflate(splitWithdrawal, year);
  const displayChange = prev
    ? deflatedBalance - deflatedPrev
    : displayContribution + displayGrowth - displayWithdrawal;
  return {
    displayChange,
    displayContribution,
    displayGrowth,
    displayWithdrawal,
    boyBalance: prev
      ? deflatedPrev
      : deflate(
          balance - splitContribution - splitGrowth + splitWithdrawal,
          year,
        ),
  };
}
