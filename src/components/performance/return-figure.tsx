"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { formatPercent } from "@/lib/utils/format";
import {
  returnCapitalState,
  type ReturnCapitalState,
  type YearFlows,
} from "@/lib/pure/investments/return-capital";

const AVERAGE_CAPITAL =
  "the year's average invested money (start balance plus half its net flows)";
const NOTES: Record<Exclude<ReturnCapitalState, "measured">, string> = {
  zeroCapital: `No return: ${AVERAGE_CAPITAL} is zero.`,
  belowZeroCapital: `Large withdrawals make this % unreliable: ${AVERAGE_CAPITAL} is below zero.`,
};
const LEFT_OUT = " Linked returns leave this year out.";

/** A row's return % (a dash for no figure), with a note when its capital
 *  isn't above zero; `linked` says whether linked returns read this row. */
export function ReturnFigure({
  row,
  linked = true,
}: {
  row: YearFlows & { annualReturnPct: number | null };
  linked?: boolean;
}) {
  const state = returnCapitalState(row);
  return (
    <>
      {row.annualReturnPct === null
        ? "—"
        : formatPercent(row.annualReturnPct, 1)}
      {state !== "measured" && (
        <HelpTip text={NOTES[state] + (linked ? LEFT_OUT : "")} />
      )}
    </>
  );
}
