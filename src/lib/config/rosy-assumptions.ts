/**
 * Where Plan Health's rosy-assumption check starts flagging a plan's own
 * assumptions (docs/CALCULATIONS.md SIM-20 names the sources).
 */

/** A return above this after the plan's inflation: about a stock-and-bond mix's long-run
 *  return after inflation (US stocks about 7%, 10-year Treasuries about 1.5%, since 1928). */
export const ROSY_REAL_RETURN_ABOVE = 0.05;
