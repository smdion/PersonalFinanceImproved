/**
 * The plan's inflation rate as the engine runs it. The engine and every view
 * that compounds the plan's flat rate read it here.
 */
import { MAX_INFLATION_RATE, MIN_INFLATION_RATE } from "@/lib/constants";

/** A stored rate held to MIN_INFLATION_RATE..MAX_INFLATION_RATE, both
 *  included. A rate that isn't a number passes through. */
export function clampInflationRate(rate: number): number {
  if (rate > MAX_INFLATION_RATE) return MAX_INFLATION_RATE;
  return rate < MIN_INFLATION_RATE ? MIN_INFLATION_RATE : rate;
}
