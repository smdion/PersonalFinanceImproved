import type { Db } from "@/lib/db";
import {
  planEndAge as planEndAgeOf,
  type PlanYears,
} from "@/lib/pure/household/household-timeline";
import {
  buildCorrelationMatrix,
  interpolateAllocations,
  portfolioMedianRate,
  type GlidePathEntry,
  type WeightedAssetClass,
} from "@/lib/pure/simulation/random";
import { simulationStockShareByAge } from "./simulation-stock-share";

/** A base input on the Simulation's returns: each age's median rate and stock share (VPW). */
export async function simulationEngineInput<Base extends PlanYears>(
  db: Db,
  input: Base,
  glidePath: GlidePathEntry[],
  assetClasses: readonly WeightedAssetClass[],
  correlations: Parameters<typeof buildCorrelationMatrix>[1],
) {
  const matrix = buildCorrelationMatrix(assetClasses, correlations);
  const simulationReturnRates: { label: string; rate: number }[] = [];
  for (let a = input.currentAge; a <= planEndAgeOf(input); a++) {
    const allocations = interpolateAllocations(glidePath, a);
    const rate = portfolioMedianRate(assetClasses, matrix, allocations);
    simulationReturnRates.push({ label: `Age ${a}`, rate });
  }
  return {
    ...input,
    returnRates: simulationReturnRates,
    stockShareByAge: await simulationStockShareByAge(db, input, glidePath),
  };
}
