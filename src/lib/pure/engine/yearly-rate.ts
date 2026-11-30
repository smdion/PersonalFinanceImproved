/** A year's amount as a rate a year (UD-01): a part year's (its `proRateFraction`, a retired
 *  year 0's share of its months) over its share; a whole year's as it is. Every yearly figure read
 *  off a part year goes through it. Its own module so a page can use it without the engine. */
import { safeDivide } from "../../utils/math";

export const yearlyRate = (amount: number, proRateFraction: number | null) =>
  safeDivide(amount, proRateFraction ?? 1, 0);

/** A year's draw as a rate a year. A part year draws its share of its target, or less when the
 *  money runs short, unless the RMD (whole by law, already a year's) forces more: so its rate is
 *  what it drew up to its target, over its share, or what it drew, whichever is larger. */
export const yearlyDraw = (y: {
  totalWithdrawal: number;
  targetWithdrawal: number;
  proRateFraction: number | null;
}) =>
  y.proRateFraction === null
    ? y.totalWithdrawal
    : Math.max(
        yearlyRate(
          Math.min(y.totalWithdrawal, y.targetWithdrawal),
          y.proRateFraction,
        ),
        y.totalWithdrawal,
      );
