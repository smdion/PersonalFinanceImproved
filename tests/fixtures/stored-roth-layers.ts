/** A stored Roth basis row's conversion layers, read as Ledgr reads a pair that has only it. */
import {
  storedConversionLayers,
  type RothBasisRollupRow,
} from "@/lib/pure/accounts/roth-basis-rollover";
import type { ConversionLayer } from "@/lib/pure/accounts/early-access";

export function storedRowLayers(stored: {
  year: number;
  conversionBasis: number;
  latestConversionYear: number | null;
}): ConversionLayer[] {
  const row: RothBasisRollupRow = {
    id: 1,
    performanceAccountId: 1,
    ownerPersonId: 1,
    contributionBasis: 0,
    isFinalized: false,
    year: stored.year,
    conversionBasis: stored.conversionBasis,
    latestConversionYear: stored.latestConversionYear,
  };
  return storedConversionLayers([row], row);
}
