/** The engine payload's tax year. */
import { filingRules } from "@/lib/config/filing-status";
import type { retirementFilingStatus } from "@/lib/pure/tax/filing-status";
import {
  readWithholdingTables,
  resolveTaxParams,
  type TaxParamsRowSets,
  type TaxSection,
} from "@/lib/pure/tax/resolve-tax-params";
import {
  type TaxYearInput,
  yearTableLimitKeys,
} from "@/lib/pure/tax/distribution-tax-rates";
import type { IrsLimitYears } from "@/lib/pure/tax/stored-tax-year";
import {
  ACCOUNT_LIMIT_KEYS,
  HELD_LIMIT_KEYS,
  requireTaxLimitKey,
} from "@/lib/config/tax-limit-keys";

/**
 * The tax year every per-year slice is resolved on, through one call,
 * and the plan's withholding table. A missing table stops the
 * projection rather than pricing that tax at a guess.
 */
export function resolveTaxYear(
  filingStatus: ReturnType<typeof retirementFilingStatus>,
  retProfiles: readonly { id: number; taxParamsYear: number | null }[],
  activeProfileId: number | null,
  allTaxParams: TaxParamsRowSets["vintage"],
  allLimits: TaxParamsRowSets["contributionLimits"],
  allTaxBrackets: TaxParamsRowSets["withholdingBrackets"],
  allLtcgBrackets: TaxParamsRowSets["ltcgBrackets"],
  allIrmaaBrackets: TaxParamsRowSets["irmaaBrackets"],
  allFplByHousehold: TaxParamsRowSets["fpl"],
  asOfYear: number,
) {
  const rows: TaxParamsRowSets = {
    vintage: allTaxParams,
    contributionLimits: allLimits,
    withholdingBrackets: allTaxBrackets,
    ltcgBrackets: allLtcgBrackets,
    irmaaBrackets: allIrmaaBrackets,
    fpl: allFplByHousehold,
  };
  // The active profile's pinned year (`tax_params_year`, null: the newest
  // enacted), even for a historical snapshot. An unseeded pin year takes
  // the newest earlier one: the projection grows it forward.
  const activeProfile = retProfiles.find((p) => p.id === activeProfileId);
  const requestedTaxYear = activeProfile?.taxParamsYear ?? undefined;
  const resolvedTax = resolveYear(rows, requestedTaxYear);
  const latestTaxYear = resolvedTax.resolvedYear;
  // No complete year of a table means an emptied one (the tax-data file is
  // applied on every start and restore). Nothing stands in for it.
  const sectionNames: Record<TaxSection, string> = {
    withholding: "withholding tables (Tax Brackets)",
    ltcg: "capital-gains brackets (LTCG Brackets)",
    irmaa: "Medicare brackets (IRMAA Tables)",
    fpl: "poverty levels (ACA/FPL)",
  };
  const missingSections = resolvedTax.missing;
  const { sectionYears } = resolvedTax;
  const ltcgBracketData = resolvedTax.ltcgByStatus;
  const irmaaBracketData = resolvedTax.irmaaByStatus;
  const fplByHouseholdData = resolvedTax.fplByHousehold;
  if (
    !everyTableYear(sectionYears) ||
    !ltcgBracketData ||
    !irmaaBracketData ||
    !fplByHouseholdData
  )
    throw new Error(
      `Tax data is missing: no complete year of ${
        missingSections.map((s) => sectionNames[s]).join(", ") || "a tax table"
      } (Settings → Reference Data).`,
    );

  // A complete year has every status's table: never a guessed empty one.
  const withholding = statusWithholding(resolvedTax, filingStatus);
  if (!withholding) throw new Error(`No ${filingStatus} withholding table.`);
  const { bracketData, rateNotes } = withholding;
  const { years: earlier, warnings: standInWarnings } = withNewerRequiredLimits(
    earlierTaxYears(rows, filingStatus, asOfYear, latestTaxYear),
    { year: latestTaxYear, limits: resolvedTax.limits },
    yearTableLimitKeys(filingStatus),
  );
  // The IRS limits of the same stored years: each projection year, and the
  // pages' year-0 caps, read their own (`yearIrsLimits`).
  const irsLimitYears: IrsLimitYears = {
    limits: resolvedTax.limits,
    limitsYear: latestTaxYear,
    ...(earlier.length > 0 && {
      earlierLimits: earlier.map((y) => ({
        year: y.latestTaxYear,
        limits: y.limitsMap,
      })),
    }),
    held: HELD_LIMIT_KEYS,
  };

  return {
    resolvedTax: { ...resolvedTax, sectionYears },
    latestTaxYear,
    earlierTaxYears: earlier,
    irsLimitYears,
    missingLimitsWarning: [
      ...missingLimitsWarning(resolvedTax.limits, allLimits, latestTaxYear),
      ...standInWarnings,
    ],
    ltcgBracketData,
    irmaaBracketData,
    fplByHouseholdData,
    bracketData,
    rateNotes,
  };
}

/** A year's limits and each table from its own newest complete year (a new
 *  year's limits can land before its withholding/IRMAA/FPL tables): the
 *  engine grows each from that year. */
function resolveYear(rows: TaxParamsRowSets, year: number | undefined) {
  return resolveTaxParams(rows, year, { onMissing: "nearest" });
}

/** True when every table has a complete year (`missing` is empty). */
function everyTableYear(
  sectionYears: Record<TaxSection, number | null>,
): sectionYears is Record<TaxSection, number> {
  return Object.values(sectionYears).every((year) => year != null);
}

/** The filing status's withholding table, read as the paycheck reads it (a
 *  negative rate reads as 0% with a note, the stored table kept); null when
 *  the year has none. */
function statusWithholding(
  resolved: ReturnType<typeof resolveYear>,
  filingStatus: ReturnType<typeof retirementFilingStatus>,
) {
  const withholding =
    resolved.withholdingBrackets?.[filingRules(filingStatus).survivorRow]
      ?.false;
  if (!withholding) return null;
  const { tables, rateNotes } = readWithholdingTables([
    {
      filingStatus,
      w4Checkbox: false,
      brackets: withholding as {
        threshold: number;
        baseWithholding: number;
        rate: number;
      }[],
    },
  ]);
  return { bracketData: tables[0]!.brackets, rateNotes };
}

/**
 * Each stored tax year before the plan's newest that a year from `asOfYear` on reads, oldest
 * first, resolved as the newest is. A year with a table missing is left out: its years read the
 * kept year before them, else the oldest kept, else the newest (`yearTaxRates`).
 */
function earlierTaxYears(
  rows: TaxParamsRowSets,
  filingStatus: ReturnType<typeof retirementFilingStatus>,
  asOfYear: number,
  newestYear: number,
) {
  const years: TaxYearInput[] = [];
  for (let year = asOfYear; year < newestYear; year++) {
    const resolved = resolveYear(rows, year);
    const taken = years.at(-1)?.latestTaxYear;
    if (resolved.resolvedYear >= newestYear || resolved.resolvedYear === taken)
      continue;
    const withholding = statusWithholding(resolved, filingStatus);
    const { ltcgByStatus, irmaaByStatus, fplByHousehold, sectionYears } =
      resolved;
    if (
      !withholding ||
      !everyTableYear(sectionYears) ||
      !ltcgByStatus ||
      !irmaaByStatus ||
      !fplByHousehold
    )
      continue;
    years.push({
      limitsMap: resolved.limits,
      bracketData: withholding.bracketData,
      ltcgBracketData: ltcgByStatus,
      irmaaBracketData: irmaaByStatus,
      fplByHousehold,
      latestTaxYear: resolved.resolvedYear,
      sectionYears,
    });
  }
  return years;
}

/**
 * A key an earlier stored year's tables require (`yearTableLimitKeys`) that its data lacks reads
 * the next newer stored year's figure, with a warning naming the year and key, never a throw.
 */
function withNewerRequiredLimits(
  earlier: TaxYearInput[],
  newest: { year: number; limits: Record<string, number> },
  keys: readonly string[],
) {
  const stored = [
    ...earlier.map((y) => ({ year: y.latestTaxYear, limits: y.limitsMap })),
    newest,
  ];
  const warnings: string[] = [];
  const years = earlier.map((entry, i) => {
    const standIns: Record<string, number> = {};
    for (const key of keys) {
      if (key in entry.limitsMap) continue;
      const source = stored.slice(i + 1).find((y) => key in y.limits);
      if (!source) continue;
      standIns[key] = source.limits[key]!;
      const { group, label } = requireTaxLimitKey(key);
      warnings.push(
        `The ${entry.latestTaxYear} tax data has no "${group}: ${label}"; the ${source.year} figure stands in. Add it in Settings → Reference Data.`,
      );
    }
    return Object.keys(standIns).length === 0
      ? entry
      : { ...entry, limitsMap: { ...entry.limitsMap, ...standIns } };
  });
  return { years, warnings };
}

/** An account-type IRS limit an earlier year has and the resolved year lacks
 *  leaves the contributions that need it uncapped (`irsLimitOrNull`): say which. */
export function missingLimitsWarning(
  limits: Record<string, number>,
  allLimits: readonly { taxYear: number; limitType: string }[],
  taxYear: number,
): string[] {
  const missing = new Set(
    allLimits
      .filter((r) => r.taxYear < taxYear && ACCOUNT_LIMIT_KEYS.has(r.limitType))
      .map((r) => r.limitType)
      .filter((key) => !(key in limits)),
  );
  if (missing.size === 0) return [];
  const names = [...missing].map((key) => {
    const entry = requireTaxLimitKey(key);
    return `${entry.group} ${entry.label.toLowerCase()}`;
  });
  return [
    `The ${taxYear} tax data has no ${names.join(", ")} limit, so contributions that need it aren't held to an IRS limit. Add it in Settings → Reference Data.`,
  ];
}
