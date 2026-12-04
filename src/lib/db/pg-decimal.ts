// PostgreSQL's numeric column, read as decimal text in the one form both
// databases return (canonicalDecimalText): "300.00" reads as "300".
import {
  entityKind,
  is,
  type ColumnBaseConfig,
  type ColumnBuilderBaseConfig,
} from "drizzle-orm";
import {
  PgNumeric,
  PgNumericBuilder,
  type AnyPgTable,
  type PgColumn,
  type PgNumericBuilderInitial,
} from "drizzle-orm/pg-core";
import { canonicalDecimalText } from "@/lib/utils/decimal-text";
import { movePoint } from "@/lib/utils/match-rate";

class PgDecimalText<
  T extends ColumnBaseConfig<"string", "PgNumeric">,
> extends PgNumeric<T> {
  static override readonly [entityKind]: string = "PgDecimalText";

  override mapFromDriverValue(value: unknown): string {
    return canonicalDecimalText(super.mapFromDriverValue(value));
  }
}

class PgDecimalTextBuilder<
  T extends ColumnBuilderBaseConfig<"string", "PgNumeric">,
> extends PgNumericBuilder<T> {
  static override readonly [entityKind]: string = "PgDecimalTextBuilder";

  build(table: AnyPgTable) {
    return new PgDecimalText(table, this.config);
  }
}

export function decimal<TName extends string>(
  name: TName,
  config: { precision: number; scale: number },
): PgNumericBuilderInitial<TName> {
  return new PgDecimalTextBuilder<{
    name: TName;
    dataType: "string";
    columnType: "PgNumeric";
    data: string;
    driverParam: string;
    enumValues: undefined;
  }>(name, config.precision, config.scale);
}

/** Whether a value is a finite number the column stores: PostgreSQL rounds it
 *  to a numeric(p,s)'s s places, then refuses p − s integer digits or more.
 *  SQLite stores any; so does a column with no precision. */
export function fitsNumericColumn(column: PgColumn, value: unknown): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  return fitsNumericText(column, String(value));
}

/** fitsNumericColumn for the decimal text a write sends, worked on its
 *  digits: a float can't hold every digit PostgreSQL rounds. */
export function fitsNumericText(column: PgColumn, text: string): boolean {
  if (!is(column, PgNumeric) || column.precision === undefined) return true;
  const places = column.scale ?? 0;
  const wholeDigits = column.precision - places;
  return movePoint(text, 0, { wholeDigits, places }) !== null;
}
