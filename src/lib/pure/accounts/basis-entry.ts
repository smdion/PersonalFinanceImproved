/**
 * A Roth basis row as a form edits it, and what a save sends: only the
 * fields the user changed, so a stored figure they didn't touch (one below
 * zero included) stays as stored.
 */
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";

/** A basis row's three fields as form text. */
export type BasisEntry = {
  contributionBasis: string;
  conversionBasis: string;
  latestConversionYear: string;
};

/** A read basis row as form text, a figure below zero as it is stored;
 *  no row reads as zeros and no year. */
export function basisEntryOf(
  row: {
    contributionBasis: number;
    conversionBasis: number;
    latestConversionYear: number | null;
    belowZero?: BasisBelowZero;
  } | null,
): BasisEntry {
  if (!row)
    return {
      contributionBasis: "0",
      conversionBasis: "0",
      latestConversionYear: "",
    };
  return {
    contributionBasis: String(
      row.belowZero?.contributionBasis ?? row.contributionBasis,
    ),
    conversionBasis: String(
      row.belowZero?.conversionBasis ?? row.conversionBasis,
    ),
    latestConversionYear:
      row.latestConversionYear != null ? String(row.latestConversionYear) : "",
  };
}

/** The fields a save sends for one row: each changed from `loaded`, or every
 *  field for a row not stored yet (`loaded` null). */
export function enteredBasis(
  loaded: BasisEntry | null,
  edited: BasisEntry,
): {
  contributionBasis?: string;
  conversionBasis?: string;
  latestConversionYear?: number | null;
} {
  const changed = (field: keyof BasisEntry) =>
    loaded == null ||
    Number(edited[field] || "0") !== Number(loaded[field] || "0");
  const year = edited.latestConversionYear;
  return {
    ...(changed("contributionBasis") && {
      contributionBasis: edited.contributionBasis || "0",
    }),
    ...(changed("conversionBasis") && {
      conversionBasis: edited.conversionBasis || "0",
    }),
    ...(changed("latestConversionYear") && {
      latestConversionYear: year ? Number(year) : null,
    }),
  };
}
