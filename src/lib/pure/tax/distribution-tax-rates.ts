/**
 * The distribution tax rates and deductions the projection engine reads: flat fallback rates,
 * the standard and senior deductions, and the bracket tables. Inputs arrive already resolved.
 */
import { estimateEffectiveTaxRate } from "@/lib/pure/engine";
import { getLtcgRate } from "@/lib/pure/tax/ltcg";
import { requireLimit } from "@/lib/pure/tax/tax-limits";
import {
  returnDeductionKeys,
  returnDeductionTerms,
} from "@/lib/pure/tax/return-deductions";
import { toNumber } from "@/lib/utils/numbers";
import {
  DEFAULT_ROTH_BRACKET_TARGET,
  MAX_EFFECTIVE_TAX_RATE,
  MAX_TAX_MULTIPLIER,
} from "@/lib/constants";
import type {
  resolveTaxParams,
  TaxSection,
} from "@/lib/pure/tax/resolve-tax-params";

type Decimal = string | null | undefined;
type ResolvedTax = ReturnType<typeof resolveTaxParams>;

/** One stored tax year, resolved: its limits and each table. */
export type TaxYearInput = {
  limitsMap: Record<string, number>;
  bracketData: { threshold: number; baseWithholding: number; rate: number }[];
  ltcgBracketData: NonNullable<ResolvedTax["ltcgByStatus"]>;
  irmaaBracketData: NonNullable<ResolvedTax["irmaaByStatus"]>;
  fplByHousehold: NonNullable<ResolvedTax["fplByHousehold"]>;
  latestTaxYear: number;
  /** The year each table came from (resolveTaxParams `sectionYears`, every table complete). */
  sectionYears: Record<TaxSection, number>;
};

type DistributionTaxRateInput = TaxYearInput & {
  settings: {
    distributionTaxRateTraditional: Decimal;
    distributionTaxRateBrokerage: Decimal;
    distributionTaxRateRoth: Decimal;
    distributionTaxRateHsa: Decimal;
    taxMultiplier: Decimal;
    grossUpForTaxes: boolean;
    rothBracketTarget: Decimal;
    rothBracketOverlay: boolean | null;
    enableRothConversions: boolean;
    rothConversionTarget: Decimal;
  };
  filingStatus: Parameters<typeof getLtcgRate>[1] | null;
  /** The stored years before `latestTaxYear` a projection year reads,
   *  oldest first (resolveTaxYear). */
  earlierTaxYears?: TaxYearInput[];
  taxParamsVersion: ResolvedTax["version"];
  accumulationExpenses: number;
  decumulationExpenses: number;
  annualExpensesVal: number;
};

const QCD_LIMIT_KEY = "qcd_annual_limit";

/** The limit keys `yearTables` requires of a stored year. */
export function yearTableLimitKeys(
  filingStatus: DistributionTaxRateInput["filingStatus"],
): string[] {
  const deduction = returnDeductionKeys(filingStatus);
  return [
    ...(deduction ? [deduction.basic, deduction.addOn] : []),
    QCD_LIMIT_KEY,
  ];
}

/** One tax year's tables, deductions and QCD limit, each table with the year it came from. */
function yearTables(
  {
    limitsMap,
    bracketData,
    ltcgBracketData,
    irmaaBracketData,
    fplByHousehold,
    latestTaxYear,
    sectionYears,
  }: TaxYearInput,
  filingStatus: DistributionTaxRateInput["filingStatus"],
) {
  // The basic deduction, the §63(f) add-on per 65+ person and the senior deduction's terms
  // (return-deductions.ts).
  const deductionTerms = returnDeductionTerms(limitsMap, filingStatus);
  return {
    taxBrackets: bracketData.length > 0 ? bracketData : undefined,
    ltcgBrackets: ltcgBracketData,
    irmaaBrackets: irmaaBracketData,
    fplByHousehold: fplByHousehold,
    // Each table's own year (taxTableYears grows each from it).
    taxBracketsYear: sectionYears.withholding,
    ltcgBracketsYear: sectionYears.ltcg,
    irmaaBracketsYear: sectionYears.irmaa,
    fplYear: sectionYears.fpl,
    // Paired with `ltcgStackBase` (tax/ltcg.ts): LTCG lookups need taxable income. From
    // `contribution_limits`; undefined when not seeded, and the LTCG helper subtracts 0.
    standardDeduction: deductionTerms.basic,
    additionalStdDeduction65PerSenior: deductionTerms.addOnPerCondition,
    obbbaSeniorDeductionPerPerson: deductionTerms.senior.perPerson,
    obbbaSeniorPhaseoutStart: deductionTerms.senior.phaseoutStart,
    obbbaSeniorPhaseoutRate: deductionTerms.senior.phaseoutRate,
    obbbaSeniorSunsetYear: deductionTerms.senior.sunsetYear,
    // Evergreen (IRC 408(d)(8)), so required like the deductions above.
    qcdAnnualLimit: requireLimit(limitsMap, QCD_LIMIT_KEY),
    // The year `bracketData` and the deductions were seeded for, not necessarily the row's year,
    // so the engine grows indexed values from the right base (`taxDataYear`'s doc comment).
    taxDataYear: latestTaxYear,
  };
}

/** The stored tax multiplier as the projection reads it: held to 0 through MAX_TAX_MULTIPLIER, with a
 *  note naming a stored value outside. A save refuses one; an older or restored row can hold it. */
export function readTaxMultiplier(stored: Decimal): {
  multiplier: number;
  notes: string[];
} {
  const value = toNumber(stored);
  const multiplier = Math.min(Math.max(value, 0), MAX_TAX_MULTIPLIER);
  if (multiplier === value) return { multiplier, notes: [] };
  return {
    multiplier,
    notes: [
      `The saved tax multiplier (${value}×) is outside 0–${MAX_TAX_MULTIPLIER}×, read as ${multiplier}×. Set it again in the retirement profile's Taxes section.`,
    ],
  };
}

export function buildDistributionTaxRates({
  settings,
  filingStatus,
  earlierTaxYears = [],
  taxParamsVersion,
  accumulationExpenses,
  decumulationExpenses,
  annualExpensesVal,
  ...newest
}: DistributionTaxRateInput) {
  const { limitsMap, bracketData, ltcgBracketData } = newest;
  // Flat distribution tax rates from the active profile's settings row (estimated from brackets
  // below when seeded). Null means unset and reads as 0, which is not a household choosing 0%.
  const dbTraditionalRate =
    settings.distributionTaxRateTraditional != null
      ? toNumber(settings.distributionTaxRateTraditional)
      : 0;
  const dbBrokerageRate =
    settings.distributionTaxRateBrokerage != null
      ? toNumber(settings.distributionTaxRateBrokerage)
      : 0;
  const taxMult = readTaxMultiplier(settings.taxMultiplier).multiplier;

  let effectiveTraditionalRate = dbTraditionalRate;
  let effectiveBrokerageRate = dbBrokerageRate;

  // The newest year's basic deduction feeds the fallback-rate estimate.
  const standardDeductionForFilingStatus = returnDeductionTerms(
    limitsMap,
    filingStatus,
  ).basic;

  if (bracketData.length > 0) {
    // Estimate effective income tax rate at retirement income level.
    // Use decumulation budget when set (it's the actual retirement spending level);
    // fall back to accumulation budget otherwise.
    const retirementIncome =
      decumulationExpenses !== accumulationExpenses
        ? decumulationExpenses
        : annualExpensesVal;
    // The flat filing-status deduction, not the 65+ figure: a single fallback rate used only
    // without seeded brackets; per-year §63(f) is applied in decumulation-year.ts.
    const estimatedRate = estimateEffectiveTaxRate(
      retirementIncome,
      bracketData,
      taxMult,
      standardDeductionForFilingStatus,
    );
    // Only override if we get a meaningful estimate (bracket data is valid)
    if (estimatedRate > 0) {
      effectiveTraditionalRate = estimatedRate;
    }
    // The LTCG rate at retirement spending, no deduction off, scaled and capped as the ordinary
    // estimate is. Goal draws (goal-draws.ts) and a year without a filing status price gains at
    // it; a year with one prices them with scheduleDGainsTax.
    effectiveBrokerageRate = filingStatus
      ? Math.min(
          getLtcgRate(retirementIncome, filingStatus, ltcgBracketData) *
            taxMult,
          MAX_EFFECTIVE_TAX_RATE,
        )
      : dbBrokerageRate;
  }

  return {
    traditionalFallbackRate: effectiveTraditionalRate,
    roth:
      settings.distributionTaxRateRoth != null
        ? toNumber(settings.distributionTaxRateRoth)
        : 0,
    hsa:
      settings.distributionTaxRateHsa != null
        ? toNumber(settings.distributionTaxRateHsa)
        : 0,
    brokerage: effectiveBrokerageRate,
    ...yearTables(newest, filingStatus),
    // Each projection year reads the newest stored year at or before it (`yearTaxRates`).
    ...(earlierTaxYears.length > 0 && {
      earlierTaxYears: earlierTaxYears.map((y) => yearTables(y, filingStatus)),
    }),
    taxMultiplier: taxMult,
    grossUpForTaxes: settings.grossUpForTaxes,
    rothBracketTarget: toNumber(
      settings.rothBracketTarget ?? String(DEFAULT_ROTH_BRACKET_TARGET),
    ),
    rothBracketOverlay: settings.rothBracketOverlay,
    enableRothConversions: settings.enableRothConversions,
    rothConversionTarget:
      settings.rothConversionTarget != null
        ? toNumber(settings.rothConversionTarget)
        : undefined,
    // The `tax_params` vintage revision for `taxDataYear`: shown as a label, and in the engine
    // input so a vintage bump changes `hashEngineInput`'s digest explicitly.
    taxParamsVersion: taxParamsVersion,
  };
}
