/**
 * The checks on a year's `incomeTax` rate tables: its source, its statuses, a first row
 * from 0, and withholding tables that are the ones derived from it.
 */
import type { TaxDataYear } from "@/lib/db/migrate/reference-reconcile-core";
import { TAX_TABLE_ROWS } from "@/lib/config/filing-status";
import { derivedWithholdingTables } from "@/lib/pure/tax/withholding-tables";

/** A table's rows as comparable text, threshold, base and rate in that order. */
const rowsText = (rows: readonly unknown[] | undefined) =>
  JSON.stringify(
    (rows ?? []).map((r) =>
      ["threshold", "baseWithholding", "rate"].map((k) =>
        r !== null && typeof r === "object" ? Reflect.get(r, k) : r,
      ),
    ),
  );

/** A year as the checks read it: parsed JSON, so any part can be missing. */
type ParsedYear = {
  incomeTax?: {
    source?: string;
    brackets?: Partial<
      Record<string, readonly { threshold?: unknown; baseTax?: unknown }[]>
    >;
  };
  withholding?: {
    tables?: Partial<
      Record<string, Partial<Record<"standard" | "checkbox", unknown[]>>>
    >;
  };
};

/** Every problem with year `y`'s `incomeTax` (none when it keys none). */
export function incomeTaxProblems(y: number, year: TaxDataYear): string[] {
  const d: ParsedYear = year;
  const it = d.incomeTax;
  if (!it) return [];
  const problems: string[] = [];
  if (!it.source?.trim()) problems.push(`${y} incomeTax: no source`);
  const statuses = [...TAX_TABLE_ROWS].sort().join(",");
  if (
    Object.keys(it.brackets ?? {})
      .sort()
      .join(",") !== statuses
  )
    problems.push(`${y} incomeTax: filing statuses must be ${statuses}`);
  for (const [st, rows] of Object.entries(it.brackets ?? {}))
    if (rows?.[0]?.threshold !== 0 || rows[0].baseTax !== 0)
      problems.push(`${y} incomeTax ${st}: the first row starts at 0, base 0`);
  // A file carries the tables derived from `incomeTax`; keyed ones that differ are refused.
  const tables = d.withholding?.tables;
  const derived = derivedWithholdingTables(year);
  for (const st of TAX_TABLE_ROWS)
    for (const kind of ["standard", "checkbox"] as const)
      if (rowsText(tables?.[st]?.[kind]) !== rowsText(derived?.[st]?.[kind]))
        problems.push(
          `${y} withholding ${st} ${kind}: not the table derived from incomeTax and the standard deduction`,
        );
  return problems;
}
