import { basisBelowZeroNote } from "@/lib/config/display-labels";
import { formatCurrency } from "@/lib/utils/format";
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";

/** The note naming each saved Roth basis figure below zero, which counts as
 *  $0 (Tax Buckets and Performance). */
export function belowZeroNote(below: BasisBelowZero): string {
  const figures = [
    below.contributionBasis != null &&
      `contribution basis ${formatCurrency(below.contributionBasis)}`,
    below.conversionBasis != null &&
      `conversion basis ${formatCurrency(below.conversionBasis)}`,
  ].filter((figure) => figure !== false);
  return basisBelowZeroNote(figures);
}

/** A basis form row's note, beside the figures it names; none without one. */
export function BelowZeroNote({ below }: { below?: BasisBelowZero }) {
  if (!below) return null;
  return (
    <p role="note" className="text-caption text-amber-600">
      {belowZeroNote(below)}
    </p>
  );
}
