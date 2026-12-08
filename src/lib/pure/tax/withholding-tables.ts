/**
 * Pub 15-T's annual percentage-method withholding tables, derived from the year's
 * Rev. Proc. § 1(j) rate table and the standard deduction the tables are built on.
 */
import {
  TAX_TABLE_ROWS,
  W4_LINE_1G,
  type FilingStatusKey,
} from "../../config/filing-status";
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

/** The keys a tax-data year derives its withholding tables from (`TaxDataYear` has them). */
export type IncomeTaxKeys = {
  /** The Rev. Proc. § 1(j) rate tables, by status. */
  incomeTax?: {
    source: string;
    notes?: string;
    brackets: Partial<Record<FilingStatusKey, RateTableRow[]>>;
  };
};
export type WithholdingKeys = {
  /** The deduction the year's Pub 15-T was built on, where it isn't the return's. */
  standardDeduction?: Partial<Record<FilingStatusKey, number>>;
  /** The cited 15-T prints half-dollars unrounded (an early-release draft). */
  unrounded?: boolean;
};

/** A year file as read, before it is checked. */
type YearSource = IncomeTaxKeys & {
  limits?: Record<string, { value: number } | undefined>;
  withholding?: WithholdingKeys & { tables?: unknown };
};

/** The withholding tables a year's `incomeTax` and standard deduction give, by status;
 *  undefined when it keys no `incomeTax`. */
export function derivedWithholdingTables(
  year: YearSource,
):
  | Partial<Record<FilingStatusKey, ReturnType<typeof withholdingTablesFrom>>>
  | undefined {
  const { incomeTax, withholding } = year;
  if (!incomeTax) return undefined;
  return Object.fromEntries(
    TAX_TABLE_ROWS.flatMap((status) => {
      const rates = incomeTax.brackets[status];
      const deduction =
        withholding?.standardDeduction?.[status] ??
        year.limits?.[`standard_deduction_${status.toLowerCase()}`]?.value;
      return rates
        ? [
            [
              status,
              withholdingTablesFrom(rates, deduction ?? NaN, status, {
                unrounded: withholding?.unrounded,
              }),
            ],
          ]
        : [];
    }),
  );
}

/** The year with `withholding.tables` derived when it keys none. A year that keys its own
 *  (an older tree of the folder) keeps them; the checks refuse ones that aren't derived. */
export function withDerivedWithholdingTables<Y extends YearSource>(year: Y): Y {
  const { withholding } = year;
  const tables = withholding?.tables
    ? undefined
    : derivedWithholdingTables(year);
  return tables && withholding
    ? { ...year, withholding: { ...withholding, tables } }
    : year;
}
