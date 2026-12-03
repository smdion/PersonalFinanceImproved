// A year's RMDs as its row reports them.

/** One owner's RMD: `amount = priorYearEndTradBalance / divisor` (`getRmdFactor` for `age`:
 *  Table III, or Table II for a spouse over 10 years younger); undefined below the table. */
export type OwnerRmd = {
  personId: number;
  personName: string;
  amount: number;
  divisor?: number;
  priorYearEndTradBalance?: number;
  age?: number;
  /** What this person's own accounts couldn't pay of the RMD (never
   *  taken from a spouse's). */
  shortfall?: number;
};
