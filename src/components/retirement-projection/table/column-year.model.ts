/** A balance column's year in the projection table. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { ColumnChangeInput, TipColor } from "../types";
import type { ProjectionState } from "../projection-table-types";
import { partsShown, type ShownPart } from "./parts-shown.model";
import { partMoneyIn } from "../own-saving";

/** A balance column's year over the parts the row shows (partsShown): the
 *  money in (partMoneyIn), growth and money out of the parts `keep` holds,
 *  set against the column's balance and the year before's. */
export function columnYear({
  yearRow,
  personFilter,
  keep,
  deflate,
  balance,
  prev,
}: {
  yearRow: EngineYearProjection;
  personFilter: ProjectionState["personFilter"];
  keep: (part: ShownPart) => boolean;
  deflate: ColumnChangeInput["deflate"];
  balance: number;
  prev: ColumnChangeInput["prev"];
}) {
  const parts = partsShown(yearRow, personFilter).filter(keep);
  const sum = (pick: (part: ShownPart) => number) =>
    parts.reduce((total, part) => total + pick(part), 0);
  const moneyIn = sum(partMoneyIn);
  return {
    moneyIn,
    ...computeColumnChange({
      deflate,
      balance,
      year: yearRow.year,
      prev,
      splitContribution: moneyIn,
      splitGrowth: sum((part) => part.growth),
      splitWithdrawal: sum((part) => part.withdrawal),
    }),
  };
}

/** A balance column's year: its change, the money in, growth and money out
 *  that make it, and where it began. With no year before, the start is the
 *  balance less this year's flows. */
export function computeColumnChange({
  deflate,
  balance,
  year,
  prev,
  splitContribution,
  splitGrowth,
  splitWithdrawal,
}: ColumnChangeInput) {
  const deflatedBalance = deflate(balance, year);
  const deflatedPrev = prev ? deflate(prev.balance, prev.year) : 0;
  const displayContribution = deflate(splitContribution, year);
  const displayGrowth = deflate(splitGrowth, year);
  const displayWithdrawal = deflate(splitWithdrawal, year);
  const displayChange = prev
    ? deflatedBalance - deflatedPrev
    : displayContribution + displayGrowth - displayWithdrawal;
  return {
    displayChange,
    displayContribution,
    displayGrowth,
    displayWithdrawal,
    boyBalance: prev
      ? deflatedPrev
      : deflate(
          balance - splitContribution - splitGrowth + splitWithdrawal,
          year,
        ),
  };
}

/** The parts a column's year change lists: money in, growth over $1, and
 *  money out. */
export function columnChangeParts({
  displayContribution,
  displayGrowth,
  displayWithdrawal,
}: Pick<
  ReturnType<typeof computeColumnChange>,
  "displayContribution" | "displayGrowth" | "displayWithdrawal"
>): { label: string; amount: number; color: TipColor }[] {
  const parts: { label: string; amount: number; color: TipColor }[] = [];
  if (displayContribution > 0)
    parts.push({
      label: "contrib",
      amount: displayContribution,
      color: "green",
    });
  if (Math.abs(displayGrowth) > 1)
    parts.push({
      label: "growth",
      amount: displayGrowth,
      color: displayGrowth >= 0 ? "blue" : "red",
    });
  if (displayWithdrawal > 0)
    parts.push({
      label: "withdrawn",
      amount: -displayWithdrawal,
      color: "red",
    });
  return parts;
}
