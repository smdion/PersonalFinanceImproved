/**
 * A withholding table's rows continue when each row's base is what the row before it
 * reaches at its threshold (IRS Publication 15-T's percentage-method tables): the shipped
 * data must, and a save that doesn't is kept with a warning naming the row.
 */
import { filingStatusLabel } from "@/lib/config/display-labels";
import type { W4FilingStatus } from "@/lib/config/filing-status";
import { formatCurrency } from "@/lib/utils/format";
import { firstRow } from "@/lib/utils/first-row";

type WithholdingRow = {
  threshold: number;
  baseWithholding: number;
  rate: number;
};

/** Each row whose base is more than $1 off what the row before it reaches at
 *  its threshold, with that expected base. */
export function withholdingContinuityBreaks(
  rows: readonly WithholdingRow[],
): (WithholdingRow & { expected: number })[] {
  return rows.slice(1).flatMap((row, i) => {
    const before = rows[i]!;
    const expected =
      before.baseWithholding + before.rate * (row.threshold - before.threshold);
    return Math.abs(row.baseWithholding - expected) > 1
      ? [{ ...row, expected }]
      : [];
  });
}

/** A save's written row with `warning` (continuityWarning) for the table
 *  that save sent: `.then(withContinuityWarning(input))` on its returning rows. */
export const withContinuityWarning =
  (table: Parameters<typeof continuityWarning>[0]) =>
  <R extends object>(rows: readonly R[]) => {
    const row = firstRow(rows);
    return row && { ...row, warning: continuityWarning(table) };
  };

/** The warning naming a saved table's first row that doesn't continue, or
 *  null when every row does. */
function continuityWarning(table: {
  filingStatus: W4FilingStatus;
  w4Checkbox: boolean;
  brackets: readonly WithholdingRow[];
}): string | null {
  const [first] = withholdingContinuityBreaks(table.brackets);
  if (!first) return null;
  const jobs = table.w4Checkbox ? " (multiple jobs)" : "";
  const name = `${filingStatusLabel(table.filingStatus)}${jobs}`;
  return `The ${name} table doesn't continue at ${formatCurrency(first.threshold)}: that row's base is ${formatCurrency(first.baseWithholding)}, but the row before it reaches ${formatCurrency(first.expected)} there. It's saved. Check it against IRS Publication 15-T.`;
}
