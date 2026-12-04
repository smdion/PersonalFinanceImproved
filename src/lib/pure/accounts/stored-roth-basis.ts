/**
 * The one read of a stored Roth basis row's figures. Basis is money put in,
 * so a figure below zero has no meaning: saves refuse one, and a row an older
 * version saved reads it as 0, named in `belowZero`.
 */

/** The stored figures read as 0 because they were below zero, as stored. */
export type BasisBelowZero = {
  contributionBasis?: number;
  conversionBasis?: number;
};

/** `row` with each basis figure below zero read as 0 and named in
 *  `belowZero`; a row with none is returned as it is. */
export function readStoredRothBasis<
  T extends { contributionBasis: number; conversionBasis: number },
>(row: T): T & { belowZero?: BasisBelowZero } {
  const belowZero: BasisBelowZero = {};
  if (row.contributionBasis < 0)
    belowZero.contributionBasis = row.contributionBasis;
  if (row.conversionBasis < 0) belowZero.conversionBasis = row.conversionBasis;
  if (Object.keys(belowZero).length === 0) return row;
  return {
    ...row,
    contributionBasis: Math.max(0, row.contributionBasis),
    conversionBasis: Math.max(0, row.conversionBasis),
    belowZero,
  };
}
