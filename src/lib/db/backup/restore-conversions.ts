/** The restore step's data converters (migration-converters.ts), with the
 *  schema's foreign keys, so a converter delete that would orphan a
 *  backup's rows is refused as it is on a live database. */
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../schema-pg";
import { log } from "@/lib/logger";
import { writeStamp } from "@/lib/utils/clock";
import { convertBackupInOrder } from "../migrate/migration-converters";
import { timestampTextMs } from "./restore-timestamps";
import type { Reference } from "../migrate/converter-writes";
import { dropRetirementSettingsCopies } from "../migrate/v0112-retirement-one-source";
import { dropRetirementSettingsRaiseRate } from "../migrate/v0112-retirement-raise-rate";

/** A schema foreign key, with what deleting its parent row does. */
type SchemaReference = Reference & {
  readonly onDelete: string | undefined;
};

/** Every single-column foreign key in the schema. */
export const SCHEMA_REFERENCES: readonly SchemaReference[] =
  Object.values<unknown>(schema)
    .filter((t) => is(t, PgTable))
    .flatMap((t) => {
      const table = getTableConfig(t);
      return table.foreignKeys.map((fk) => {
        const r = fk.reference();
        return {
          child: table.name,
          column: r.columns[0]!.name,
          parent: getTableConfig(r.foreignTable).name,
          onDelete: fk.onDelete,
        };
      });
    });

/** The day a restore's converters read: when the backup was made (an export's
 *  `exportedAt` text, a saved version's creation), else the restore's one clock
 *  read, which also caps it: a backup is never made after its restore. */
function restoreDay(madeAt: string | Date | undefined): Date {
  const now = writeStamp();
  let made: number | undefined;
  if (typeof madeAt === "string") made = timestampTextMs(madeAt);
  else if (madeAt instanceof Date) made = madeAt.getTime();
  return made !== undefined && made < now.getTime() ? new Date(made) : now;
}

/** Every registered converter over a restored backup, in registry order, on
 *  the backup's day (restoreDay); then the settings columns tags 0026 and
 *  0028 drop, which converters read, go. */
export function convertRestoredBackup(
  tables: Record<string, unknown[]>,
  madeAt: string | Date | undefined,
) {
  for (const { tag, run } of convertBackupInOrder(
    tables,
    undefined,
    SCHEMA_REFERENCES,
    restoreDay(madeAt),
  ))
    log("info", "backup_conversion", { tag, ...run });
  dropRetirementSettingsCopies(tables);
  dropRetirementSettingsRaiseRate(tables);
}
