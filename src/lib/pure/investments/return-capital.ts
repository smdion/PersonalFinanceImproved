/** A year's Simple Dietz capital, what it says about the year's return, and
 *  what linked returns read of the year (DESIGN § Return %). Pure. */

/** A year's flows as the return weighs them, named as a stored row's columns. */
export type YearFlows = {
  beginningBalance: number;
  /** Employee and employer money. */
  totalContributions: number;
  distributions: number;
  fees: number;
  rollovers: number;
};

/** The same flows as a rollup (returns.ts's Rollup) names them. */
type RollupFlows = Record<
  "beginBal" | "contribs" | "distributions" | "fees" | "rollovers",
  number
>;

/** A rollup's flows under the stored columns' names. */
export function rollupFlows(rollup: RollupFlows): YearFlows {
  return {
    beginningBalance: rollup.beginBal,
    totalContributions: rollup.contribs,
    distributions: rollup.distributions,
    fees: rollup.fees,
    rollovers: rollup.rollovers,
  };
}

/** The capital a year's return is measured on: the start balance plus half
 *  the net flows. */
export function returnCapital(flows: YearFlows): number {
  const netFlows =
    flows.totalContributions +
    flows.rollovers -
    flows.distributions -
    flows.fees;
  return flows.beginningBalance + netFlows / 2;
}

/**
 * What a year's capital says about its return: zero gives no figure; below
 * zero gives real arithmetic but not a meaningful return. The UI words it.
 */
export type ReturnCapitalState =
  "measured" | "zeroCapital" | "belowZeroCapital";

export function returnCapitalState(flows: YearFlows): ReturnCapitalState {
  const capital = returnCapital(flows);
  if (capital === 0) return "zeroCapital";
  return capital < 0 ? "belowZeroCapital" : "measured";
}

/** A year's return as linked returns read it: null (left out) unless its
 *  capital is above zero. */
export function linkableReturn(
  flows: YearFlows,
  yearReturn: number | null,
): number | null {
  return returnCapitalState(flows) === "measured" ? yearReturn : null;
}

/** `linkableReturn` for a summed year (aggregateAccountsByYear's rows). */
export function linkableRollupReturn(
  year: RollupFlows & { returnPct: number | null },
): number | null {
  return linkableReturn(rollupFlows(year), year.returnPct);
}
