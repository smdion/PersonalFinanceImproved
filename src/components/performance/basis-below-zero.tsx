import { basisBelowZeroNote } from "@/lib/config/display-labels";
import { formatCurrency } from "@/lib/utils/format";
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";

const BASIS_FIELDS = ["contributionBasis", "conversionBasis"] as const;
export type BasisField = (typeof BASIS_FIELDS)[number];
const FIELD_TEXT: Record<BasisField, string> = {
  contributionBasis: "contribution basis",
  conversionBasis: "conversion basis",
};

/** The note naming saved Roth basis figures below zero, each with its field;
 *  they count as $0 (Tax Buckets and Performance). */
export function figuresBelowZeroNote(figures: [BasisField, number][]): string {
  return basisBelowZeroNote(
    figures.map(
      ([field, figure]) => `${FIELD_TEXT[field]} ${formatCurrency(figure)}`,
    ),
  );
}

/** A field's saved figure below zero, paired with its field for a note; none when it isn't. */
export function belowZeroFigure(
  below: BasisBelowZero | undefined,
  field: BasisField,
): [BasisField, number][] {
  const figure = below?.[field];
  return figure == null ? [] : [[field, figure]];
}

/** The note for one row's saved figures below zero. */
export function belowZeroNote(below: BasisBelowZero): string {
  return figuresBelowZeroNote(
    BASIS_FIELDS.flatMap((field) => belowZeroFigure(below, field)),
  );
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
