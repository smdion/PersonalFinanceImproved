/** Writes held to what each PostgreSQL numeric column stores, on both
 *  databases: SQLite stores any number, so a value only PostgreSQL refuses
 *  would also fail a later move of the data to PostgreSQL. */
import {
  getTableColumns,
  getTableName,
  is,
  type Column,
  type Table,
} from "drizzle-orm";
import { PgNumeric, PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod/v4";
import { zDecimal } from "@/lib/utils/zod-fields";
import * as pgSchema from "./schema-pg";
import { fitsNumericColumn, fitsNumericText } from "./pg-decimal";

export type BoundedColumn = PgNumeric<never> & { precision: number };

/** Every table of the PostgreSQL schema. */
export function pgTables(): PgTable[] {
  const exported: unknown[] = Object.values(pgSchema);
  return exported.filter((t): t is PgTable => is(t, PgTable));
}

/** The PostgreSQL table of a name, whichever dialect's table names it. */
function pgTableNamed(name: string): PgTable {
  const table = pgTables().find((t) => getTableName(t) === name);
  if (!table) throw new Error(`No PostgreSQL table ${name}`);
  return table;
}

/** A table's numeric columns with a precision, by property key, as its
 *  PostgreSQL twin declares them. */
export function boundedColumns(table: Table): [string, BoundedColumn][] {
  return Object.entries(
    getTableColumns(pgTableNamed(getTableName(table))),
  ).filter(
    (entry): entry is [string, BoundedColumn] =>
      is(entry[1], PgNumeric) && entry[1].precision !== undefined,
  );
}

/** The digits a column holds before the decimal point. */
export const wholeDigits = (column: BoundedColumn) =>
  column.precision - (column.scale ?? 0);

/** A sent number or decimal string that its column can't hold. False for
 *  anything else (absent, or not a number: the field's own check). */
export function overflowsColumn(column: BoundedColumn, sent: unknown) {
  if (typeof sent === "string")
    return (
      sent.trim() !== "" &&
      Number.isFinite(Number(sent)) &&
      !fitsNumericText(column, sent)
    );
  return (
    typeof sent === "number" &&
    Number.isFinite(sent) &&
    !fitsNumericColumn(column, sent)
  );
}

const tooLarge = (column: BoundedColumn) =>
  `Too large: at most ${wholeDigits(column)} digits before the decimal point`;

/**
 * A refinement for a write input whose keys name `table`'s columns (either
 * dialect's table): each numeric value must fit its column, refused at its
 * own key. Other keys pass.
 */
export function fitsColumnsOf(table: Table) {
  const columns = boundedColumns(table);
  return (input: Record<string, unknown>, ctx: z.RefinementCtx) => {
    for (const [key, column] of columns)
      if (overflowsColumn(column, input[key]))
        ctx.addIssue({
          code: "custom",
          message: tooLarge(column),
          path: [key],
        });
  };
}

/** One column's bound as `.refine` arguments: for a field set that several
 *  inputs share or extend, where a refinement on each object would repeat. */
export function fitsColumn(column: Column) {
  const bounded = boundedColumns(column.table).find(
    ([, c]) => c.name === column.name,
  )?.[1];
  if (!bounded) throw new Error(`${column.name} is not a numeric column`);
  return [
    (sent: unknown) => !overflowsColumn(bounded, sent),
    { message: tooLarge(bounded) },
  ] as const;
}

/** zDecimal held to one column (fitsColumn). */
export const zDecimalFor = (column: Column) =>
  zDecimal.refine(...fitsColumn(column));

/** zDecimalFor for text read into a number before it's stored: the number
 *  holds fewer digits than the text, so both must fit. */
export function zDecimalReadAsNumberFor(column: Column) {
  const [fits, message] = fitsColumn(column);
  return zDecimal.refine((sent) => fits(sent) && fits(Number(sent)), message);
}
