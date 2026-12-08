/** The one tax-parameter resolver every tax consumer calls. Values live only in the per-year
 *  tables; optional `tax_params` rows just label the `version`. Year: the requested one, else
 *  newest with data; a missing requested year follows `onMissing`; no rows at all throws. */

import { TAX_TABLE_ROWS } from "@/lib/config/filing-status";
import { storedYearFor } from "./stored-tax-year";

/**
 * The three per-slice entry shapes, kept local so the resolver has no
 * dependency on the DB layer. Structurally identical to the same-named
 * types in `db/schema-pg.ts` and the Zod schemas in `db/shapes/json-schemas.ts`.
 */
type TaxBracketEntry = {
  threshold: number;
  baseWithholding: number;
  rate: number;
};
type LtcgBracketEntry = { threshold: number | null; rate: number };
type IrmaaBracketEntry = {
  magiThreshold: number;
  annualSurcharge: number;
  partB?: number;
  partD?: number;
};

// ── Input row shapes (already fetched from the DB by the caller) ───────

interface TaxParamsVintageRow {
  taxYear: number;
  version: number;
}
interface ContributionLimitRow {
  taxYear: number;
  limitType: string;
  value: number | string;
}
interface WithholdingBracketRow {
  taxYear: number;
  filingStatus: string;
  w4Checkbox: boolean;
  brackets: TaxBracketEntry[];
}
interface LtcgBracketRow {
  taxYear: number;
  filingStatus: string;
  brackets: LtcgBracketEntry[];
}
interface IrmaaBracketRow {
  taxYear: number;
  filingStatus: string;
  brackets: IrmaaBracketEntry[];
}
interface FplRow {
  taxYear: number;
  amounts: Record<string, number>;
}

export interface TaxParamsRowSets {
  vintage: TaxParamsVintageRow[];
  contributionLimits: ContributionLimitRow[];
  withholdingBrackets: WithholdingBracketRow[];
  ltcgBrackets: LtcgBracketRow[];
  irmaaBrackets: IrmaaBracketRow[];
  fpl: FplRow[];
}

interface ResolveTaxParamsOptions {
  /** A `requestedYear` with no data: "nearest" (default, retirement) = newest year ≤ it, else
   *  oldest; "throw" rejects; "null" (paycheck) returns null so a picked year with no tables
   *  shows empty, never another year's figures. */
  onMissing?: "throw" | "nearest" | "null";
}

/** The yearly tables besides contribution limits. */
export type TaxSection = "withholding" | "ltcg" | "irmaa" | "fpl";

// ── Output shape ─────────────────────────────────────────────────────

interface ResolvedTaxParams {
  /** The year whose value rows were actually used. */
  resolvedYear: number;
  /** `tax_params.version` for `resolvedYear`, or 0 when no vintage row exists. */
  version: number;
  /** `contribution_limits` for `resolvedYear` as a `limitType -> value` map. */
  limits: Record<string, number>;
  /** `tax_brackets` for `resolvedYear`, keyed `[filingStatus][w4Checkbox]` -> ordered bracket
   *  list; `undefined` when no year has rows (nothing stands in). */
  withholdingBrackets:
    Record<string, Record<"true" | "false", TaxBracketEntry[]>> | undefined;
  /** `ltcg_brackets` for `resolvedYear`, keyed by filing status. `undefined` when none. */
  ltcgByStatus: Record<string, LtcgBracketEntry[]> | undefined;
  /** `irmaa_brackets` for `resolvedYear`, keyed by filing status. `undefined` when none. */
  irmaaByStatus: Record<string, IrmaaBracketEntry[]> | undefined;
  /** `fpl_by_household` for `resolvedYear` as a `size -> dollars` map. `undefined` when none. */
  fplByHousehold: Record<number, number> | undefined;
  /** The year each section's rows came from: its own newest complete year ≤ the limits year,
   *  else its oldest complete year (null = none at all). A section ahead of the limits year
   *  waits for that year's limits. */
  sectionYears: Record<TaxSection, number | null>;
  /** Sections with no complete year at all. */
  missing: TaxSection[];
  /** The limits of the withholding tables' own year (its newest stored limits year at or before
   *  it, else the oldest); `limits` when the tables are `resolvedYear`'s or none are stored. */
  withholdingLimits: Record<string, number>;
}

// ── Implementation ──────────────────────────────────────────────────

function toNum(v: number | string): number {
  return typeof v === "number" ? v : parseFloat(v);
}

/** Every distinct `tax_year` with `contribution_limits` rows, the slice `requireLimit()` throws
 *  on, so brackets seeded early can't make a year without limits "newest". The other slices
 *  resolve per section (`sectionYears`). */
export function candidateYears(
  rows: Pick<TaxParamsRowSets, "contributionLimits">,
): number[] {
  return [...new Set(rows.contributionLimits.map((r) => r.taxYear))].sort(
    (a, b) => a - b,
  );
}

function pickYear(
  years: number[],
  requestedYear: number | undefined,
  onMissing: "throw" | "nearest" | "null",
): number | null {
  if (years.length === 0) {
    throw new Error(
      "resolveTaxParams: no tax reference data present (contribution_limits is empty)",
    );
  }
  if (requestedYear == null) return years[years.length - 1]!;
  if (years.includes(requestedYear)) return requestedYear;
  if (onMissing === "throw") {
    throw new Error(
      `resolveTaxParams: no tax data for year ${requestedYear} (have ${years.join(", ")})`,
    );
  }
  if (onMissing === "null") return null;
  return storedYearOf(years, requestedYear);
}

/** `storedYearFor` over sorted, non-empty `years`: the newest ≤ `year`, else the oldest. */
function storedYearOf(years: readonly number[], year: number): number {
  return storedYearFor(
    years.slice(0, -1),
    years[years.length - 1]!,
    (y) => y,
    year,
  );
}

/**
 * The paycheck's tax year: a picked year's tables, or null when none are stored (shown empty),
 * else the as-of year's, else the newest stored year before it, else the oldest. Withholding
 * reads its own newest complete year at or before it (`sectionYears`), as the projection does.
 */
export function resolvePaycheckTaxParams(
  rows: TaxParamsRowSets,
  asOfYear: number,
): ResolvedTaxParams;
export function resolvePaycheckTaxParams(
  rows: TaxParamsRowSets,
  asOfYear: number,
  pickedYear: number | undefined,
): ResolvedTaxParams | null;
export function resolvePaycheckTaxParams(
  rows: TaxParamsRowSets,
  asOfYear: number,
  pickedYear?: number,
): ResolvedTaxParams | null {
  return pickedYear != null
    ? resolveTaxParams(rows, pickedYear, { onMissing: "null" })
    : resolveTaxParams(rows, asOfYear, { onMissing: "nearest" });
}

// Overloads: only `onMissing: "null"` can return null.
export function resolveTaxParams(
  rows: TaxParamsRowSets,
  requestedYear: number | undefined,
  opts: { onMissing: "null" },
): ResolvedTaxParams | null;
export function resolveTaxParams(
  rows: TaxParamsRowSets,
  requestedYear?: number,
  opts?: { onMissing?: "throw" | "nearest" },
): ResolvedTaxParams;
export function resolveTaxParams(
  rows: TaxParamsRowSets,
  requestedYear?: number,
  opts: ResolveTaxParamsOptions = {},
): ResolvedTaxParams | null {
  const onMissing = opts.onMissing ?? "nearest";
  const limitYears = candidateYears(rows);
  const resolvedYear = pickYear(limitYears, requestedYear, onMissing);
  if (resolvedYear == null) return null;

  const version =
    rows.vintage.find((v) => v.taxYear === resolvedYear)?.version ?? 0;

  const limits = limitsOf(rows, resolvedYear);

  // Each section's year: its own newest complete year (see `sectionYears`).
  const sectionYears: Record<TaxSection, number | null> = {
    withholding: pickSectionYear(
      completeYears(rows.withholdingBrackets, (r) => !r.w4Checkbox),
      resolvedYear,
    ),
    ltcg: pickSectionYear(completeYears(rows.ltcgBrackets), resolvedYear),
    irmaa: pickSectionYear(completeYears(rows.irmaaBrackets), resolvedYear),
    fpl: pickSectionYear(
      [...new Set(rows.fpl.map((r) => r.taxYear))].sort((a, b) => a - b),
      resolvedYear,
    ),
  };

  const whRows = rows.withholdingBrackets.filter(
    (r) => r.taxYear === sectionYears.withholding,
  );
  let withholdingBrackets:
    Record<string, Record<"true" | "false", TaxBracketEntry[]>> | undefined;
  if (whRows.length > 0) {
    withholdingBrackets = {};
    for (const r of whRows) {
      (withholdingBrackets[r.filingStatus] ??= {} as Record<
        "true" | "false",
        TaxBracketEntry[]
      >)[r.w4Checkbox ? "true" : "false"] = r.brackets;
    }
  }

  const ltcgRows = rows.ltcgBrackets.filter(
    (r) => r.taxYear === sectionYears.ltcg,
  );
  const ltcgByStatus =
    ltcgRows.length > 0
      ? Object.fromEntries(ltcgRows.map((r) => [r.filingStatus, r.brackets]))
      : undefined;

  const irmaaRows = rows.irmaaBrackets.filter(
    (r) => r.taxYear === sectionYears.irmaa,
  );
  const irmaaByStatus =
    irmaaRows.length > 0
      ? Object.fromEntries(irmaaRows.map((r) => [r.filingStatus, r.brackets]))
      : undefined;

  const fplRow = rows.fpl.find((r) => r.taxYear === sectionYears.fpl);
  const fplByHousehold = fplRow
    ? Object.fromEntries(
        Object.entries(fplRow.amounts).map(([k, v]) => [Number(k), v]),
      )
    : undefined;

  return {
    resolvedYear,
    version,
    limits,
    withholdingBrackets,
    ltcgByStatus,
    irmaaByStatus,
    fplByHousehold,
    sectionYears,
    missing: (Object.keys(sectionYears) as TaxSection[]).filter(
      (k) => sectionYears[k] === null,
    ),
    withholdingLimits:
      sectionYears.withholding == null ||
      sectionYears.withholding === resolvedYear
        ? limits
        : limitsOf(rows, storedYearOf(limitYears, sectionYears.withholding)),
  };
}

/** `contribution_limits` for one year as a `limitType -> value` map. */
function limitsOf(
  rows: TaxParamsRowSets,
  year: number,
): Record<string, number> {
  const limits: Record<string, number> = {};
  for (const r of rows.contributionLimits)
    if (r.taxYear === year) limits[r.limitType] = toNum(r.value);
  return limits;
}

/** Stored withholding tables as every reader (projection, paycheck, job net pay) prices them:
 *  a negative rate reads as 0%, never a negative tax, with a note naming the table (`rateNotesOf`:
 *  the tables a reader used). Stored rows are kept; a table with no negative rate is the same object. */
export function readWithholdingTables<
  R extends Pick<WithholdingBracketRow, "filingStatus" | "w4Checkbox"> & {
    brackets: readonly { rate: number }[];
  },
>(
  rows: readonly R[],
): {
  tables: R[];
  rateNotes: string[];
  rateNotesOf: (used: ReadonlySet<R>) => string[];
} {
  const noted = new Map<R, string>();
  const tables = rows.map((row) => {
    if (!row.brackets.some((b) => b.rate < 0)) return row;
    const table = {
      ...row,
      brackets: row.brackets.map((b) => (b.rate < 0 ? { ...b, rate: 0 } : b)),
    };
    noted.set(
      table,
      `The ${row.filingStatus}${row.w4Checkbox ? " Step 2(c)" : ""} withholding table (Tax Brackets) has a negative rate, read as 0%. Fix it in Settings → Reference Data.`,
    );
    return table;
  });
  const rateNotesOf = (used: ReadonlySet<R>) =>
    tables.flatMap((t) => (used.has(t) ? (noted.get(t) ?? []) : []));
  return { tables, rateNotes: [...noted.values()], rateNotesOf };
}

/** Years whose rows cover every required filing status (`keep` narrows
 *  which rows count — withholding's standard, non-2(c) table). */
function completeYears<R extends { taxYear: number; filingStatus: string }>(
  rows: readonly R[],
  keep: (r: R) => boolean = () => true,
): number[] {
  const byYear = new Map<number, Set<string>>();
  for (const r of rows)
    if (keep(r))
      (
        byYear.get(r.taxYear) ??
        byYear.set(r.taxYear, new Set()).get(r.taxYear)!
      ).add(r.filingStatus);
  return [...byYear]
    .filter(([, statuses]) => TAX_TABLE_ROWS.every((f) => statuses.has(f)))
    .map(([y]) => y)
    .sort((a, b) => a - b);
}

/** Newest year ≤ `limitsYear`, else the oldest; null when there are none. */
function pickSectionYear(years: number[], limitsYear: number): number | null {
  return years.length === 0 ? null : storedYearOf(years, limitsYear);
}
