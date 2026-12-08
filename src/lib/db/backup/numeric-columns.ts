/**
 * The check a restore or import into PostgreSQL runs on a backup's numbers:
 * a value its numeric column can't hold is refused, named, before anything
 * is written. SQLite stores any number, so a SQLite restore keeps them.
 */
import { getTableName } from "drizzle-orm";
import {
  boundedColumns,
  overflowsColumn,
  pgTables,
  wholeDigits,
} from "../column-bounds";
import { BackupRefusal, type BackupSource } from "./backup-refusal";

/** A backup number too large for its column, and the rows that held it. */
type Oversize = {
  table: string;
  column: string;
  value: unknown;
  rows: number;
  digits: number;
};

export class NumericColumnRefusal extends BackupRefusal {
  constructor(
    readonly oversize: Oversize[],
    from: BackupSource,
  ) {
    super(
      `This backup holds numbers too large for their columns on PostgreSQL: ${oversize
        .map(
          (o) =>
            `${o.table}.${o.column} = ${JSON.stringify(o.value)} (${o.rows} ${o.rows === 1 ? "row" : "rows"}; at most ${o.digits} digits before the decimal point)`,
        )
        .join(
          "; ",
        )}. Nothing was changed. ${from === "restore" ? "Restore another version." : "Correct the backup, and try again."}`,
    );
    this.name = "NumericColumnRefusal";
  }
}

const isRow = (row: unknown): row is Record<string, unknown> =>
  typeof row === "object" && row !== null;

/** Throws NumericColumnRefusal when a backup row holds a number its
 *  PostgreSQL column can't; rows are keyed by column name. */
export function refuseOversizeNumbers(
  tables: Record<string, unknown[]>,
  from: BackupSource,
): void {
  const found = new Map<string, Oversize>();
  for (const table of pgTables()) {
    const name = getTableName(table);
    const rows = tables[name];
    if (!rows) continue;
    const columns = boundedColumns(table);
    for (const row of rows.filter(isRow))
      for (const [, column] of columns) {
        const value = row[column.name];
        if (!overflowsColumn(column, value)) continue;
        const key = `${name}\0${column.name}\0${JSON.stringify(value)}`;
        const seen = found.get(key);
        if (seen) seen.rows++;
        else
          found.set(key, {
            table: name,
            column: column.name,
            value,
            rows: 1,
            digits: wholeDigits(column),
          });
      }
  }
  if (found.size > 0) throw new NumericColumnRefusal([...found.values()], from);
}
