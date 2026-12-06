/**
 * What a tax-data file's format promises. This Ledgr reads formats 1 to
 * `TAX_DATA_FORMAT_VERSION`; format 2 may hold a limit value of $1,000,000 or
 * more, which an install before migration 0025 can't store.
 */
import {
  TAX_DATA_FORMAT_VERSION,
  type TaxDataFile,
} from "@/lib/db/migrate/reference-reconcile-core";

/** The first format whose files may hold a limit value of this size or more. */
const LARGE_VALUE = 1_000_000;
const LARGE_VALUE_FORMAT = 2;

/** Every problem with the file's format: one this Ledgr can't read, or a
 *  value too large for the format it claims. */
export function formatProblems(file: TaxDataFile): string[] {
  const format = file.formatVersion;
  if (
    !Number.isInteger(format) ||
    format < 1 ||
    format > TAX_DATA_FORMAT_VERSION
  )
    return [
      `format ${format} (this Ledgr reads 1 to ${TAX_DATA_FORMAT_VERSION})`,
    ];
  if (format >= LARGE_VALUE_FORMAT) return [];
  return Object.entries(file.years).flatMap(([year, data]) =>
    Object.entries(data.limits)
      .filter(([, limit]) => limit.value >= LARGE_VALUE)
      .map(
        ([key]) =>
          `${year} ${key}: a value of $1,000,000 or more needs format ${LARGE_VALUE_FORMAT}`,
      ),
  );
}
