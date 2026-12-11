/**
 * The plan's inflation rate and post-retirement raise as the engine runs
 * them. The engine, its inflation path and every view that compounds the
 * plan's flat rate read them here.
 */
import {
  MAX_INFLATION_RATE,
  MAX_POST_RETIREMENT_RAISE,
  MIN_INFLATION_RATE,
  MIN_POST_RETIREMENT_RAISE,
} from "@/lib/constants";

/** A stored rate held to MIN_INFLATION_RATE..MAX_INFLATION_RATE, both
 *  included. A rate that isn't a number passes through. */
export function clampInflationRate(rate: number): number {
  if (rate > MAX_INFLATION_RATE) return MAX_INFLATION_RATE;
  return rate < MIN_INFLATION_RATE ? MIN_INFLATION_RATE : rate;
}

/** A stored raise held to MIN_POST_RETIREMENT_RAISE..MAX_POST_RETIREMENT_RAISE;
 *  no raise stays none. */
export function clampPostRetirementRaise(raise: number): number;
export function clampPostRetirementRaise(
  raise: number | undefined,
): number | undefined;
export function clampPostRetirementRaise(
  raise: number | undefined,
): number | undefined {
  if (raise === undefined) return undefined;
  if (raise > MAX_POST_RETIREMENT_RAISE) return MAX_POST_RETIREMENT_RAISE;
  return raise < MIN_POST_RETIREMENT_RAISE ? MIN_POST_RETIREMENT_RAISE : raise;
}
