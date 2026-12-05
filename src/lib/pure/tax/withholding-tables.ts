/**
 * Pub 15-T's annual percentage-method withholding tables, derived from the year's
 * Rev. Proc. § 1(j) rate table and the standard deduction the tables are built on.
 */
import { W4_LINE_1G, type FilingStatusKey } from "../../config/filing-status";
import { roundToCents } from "../../utils/math";

/** One Rev. Proc. rate-table row: `baseTax` plus `rate` of taxable income over `threshold`. */
export type RateTableRow = { threshold: number; baseTax: number; rate: number };

/** One Pub 15-T row: `baseWithholding` plus `rate` of the adjusted annual wage over
 *  `threshold` (columns A, C, D). Keys in the order the stored tables have them. */
type WithholdingRow = {
  rate: number;
  threshold: number;
  baseWithholding: number;
};

/** A figure that isn't a number (a year still being filled in) stays blank (NaN). */
const num = (v: unknown) => (typeof v === "number" ? v : NaN);

/** STANDARD: the rate table moved up by the deduction less line 1g. Checkbox: every figure
 *  halved, moved up by half the deduction. Thresholds round to whole dollars (half up) and
 *  bases to cents, as a final 15-T prints them; `unrounded` (the 2027 draft) keeps them exact. */
export function withholdingTablesFrom(
  rateTable: readonly RateTableRow[],
  standardDeduction: number,
  status: FilingStatusKey,
  { unrounded = false }: { unrounded?: boolean } = {},
): { standard: WithholdingRow[]; checkbox: WithholdingRow[] } {
  const dollars = (v: number) => (unrounded ? v : Math.floor(v + 0.5));
  const cents = (v: number) => (unrounded ? v : roundToCents(v));
  const deduction = num(standardDeduction);
  const table = (shift: number, share: number): WithholdingRow[] => [
    { rate: 0, threshold: 0, baseWithholding: 0 },
    ...rateTable.map((r) => ({
      rate: num(r.rate),
      threshold: dollars(num(r.threshold) * share + shift),
      baseWithholding: cents(num(r.baseTax) * share),
    })),
  ];
  return {
    standard: table(deduction - W4_LINE_1G[status], 1),
    checkbox: table(deduction / 2, 1 / 2),
  };
}
