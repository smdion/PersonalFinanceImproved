/**
 * An account's penalty-free dollars in a plan year, with 59½ judged by month: a year's
 * draws are spread evenly over its months, and those before 59½ are charged.
 */
import type { EarlyAccessRule } from "@/lib/config/account-types.types";
import {
  earlyAccessSlices,
  penaltyFreePrefixAmount,
  type SliceAccount,
} from "@/lib/pure/accounts/early-access";
import { shareOfYearBeforeAge, type Birth } from "@/lib/pure/household/age";
import { ageInYear } from "@/lib/utils/date";

/** In the year 59½ falls: the share of the year's months before it, and the
 *  dollars penalty-free before it, which are fewer than after. */
export type BeforeAge59Half = { share: number; penaltyFreeAmount: number };

/** An owned account's year (`penaltyFreeThisYear`). */
export type PenaltyFreeYear = {
  /** Age at Dec 31. */
  currentAge: number;
  age59HalfMet: boolean;
  penaltyFreeAmount: number;
  beforeAge59Half?: BeforeAge59Half;
};

/** An owned account's year. 59½ is met once a month of the year comes after
 *  it, so the year 59½ falls in is drawable; that year also gives the dollars
 *  free before 59½ and the share of months before it. */
export function penaltyFreeThisYear(
  rule: EarlyAccessRule,
  account: Omit<SliceAccount, "age59HalfMet" | "currentAge"> & { birth: Birth },
): PenaltyFreeYear {
  const currentAge = ageInYear(account.birth.year, account.currentYear);
  const share = shareOfYearBeforeAge(
    account.birth,
    "penaltyFree",
    account.currentYear,
  );
  const freeWith = (age59HalfMet: boolean) => {
    const slices = earlyAccessSlices(rule, {
      ...account,
      currentAge,
      age59HalfMet,
    });
    return slices ? penaltyFreePrefixAmount(slices) : account.balance;
  };
  const age59HalfMet = share < 1;
  const year = {
    currentAge,
    age59HalfMet,
    penaltyFreeAmount: freeWith(age59HalfMet),
  };
  if (share <= 0 || !age59HalfMet) return year;
  const before = freeWith(false);
  return before < year.penaltyFreeAmount
    ? { ...year, beforeAge59Half: { share, penaltyFreeAmount: before } }
    : year;
}
