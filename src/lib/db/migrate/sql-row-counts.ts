/**
 * The tables a plain-SQL data tag adds rows to or deletes rows from, by tag
 * (DESIGN § Data-converting migrations). The release gate's row-count check
 * reads them beside the converters' `rowCounts` (scripts/migration-row-counts.ts).
 */
import type { DataConverter } from "./migration-converters";

export const SQL_TAG_ROW_COUNTS: Readonly<
  Record<string, NonNullable<DataConverter["rowCounts"]>>
> = {
  "0027_v0112_first_retirement_profile": {
    grows: ["retirement_profiles", "retirement_profile_people", "app_settings"],
  },
};
