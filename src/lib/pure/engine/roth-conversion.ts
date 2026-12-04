/**
 * Roth conversions fill remaining bracket room, tax paid from brokerage. Runs after the year's draw
 * (RMD first), before growth; the conversion feeds the MAGI the IRMAA and ACA checks read.
 */
import type {
  TaxBuckets,
  AccountBalances,
} from "../accounts/account-balances.types";
import { roundToCents } from "../../utils/math";
import { getAllCategories, isOverflowTarget } from "../../config/account-types";
import { conversionCategoryShares } from "./conversion-categories";
import type { IrmaaBracket } from "../../config/irmaa-tables";
import { irmaaConversionCap } from "./conversion-irmaa-cap";
import {
  debitConvertedParts,
  payConversionTaxFromParts,
  type ConversionParts,
} from "./individual-accounts/conversion";
import type { WithholdingBracket } from "./tax-estimation";
import {
  conversionOff,
  conversionRoomFor,
  convertiblePreTax,
} from "./conversion-room";
import { conversionTaxPaid, type ConversionTaxTerms } from "./conversion-tax";
import { conversionIncome, type ConversionYear } from "./conversion-income";
import type { NonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";

export interface RothConversionInput {
  enableRothConversions: boolean | undefined;
  taxBrackets: WithholdingBracket[] | null | undefined;
  taxMultiplier?: number;
  /** Standard deduction (Pub 15-T Worksheet 1A residual) for bracket room and conversion tax;
   *  undefined omits it, overstating income. */
  standardDeduction?: number;
  rothConversionTarget: number | undefined;
  rothBracketTarget: number | undefined;
  /** Total Traditional withdrawals this year (including RMD). */
  totalTraditionalWithdrawal: number;
  /** Social Security (gross, and taxable as priced before the conversion); work-month wages. */
  socialSecurity: { gross: number; taxable: number };
  wages: number;
  /** Brokerage capital gains portion (for MAGI computation). */
  brokerageGainsPortion: number;
  /** Non-qualified Roth growth income (taxFromSlots.rothTaxableGrowth): ordinary income, counted
   *  in this year's taxable income and MAGI before sizing the conversion. */
  rothTaxableGrowth: number;
  /** The IRMAA cap, when on: brackets grown to year N+2's vintage (`grownIrmaaBracketsForCap`), and
   *  the year before the conversion as its record reads it, a whole tax year (`irmaaCapYear`). */
  irmaa?: { brackets: Record<string, IrmaaBracket[]>; year: ConversionYear };
  filingStatus?: ReturnFilingStatus | null;
  /** Current tax buckets (read only). */
  balances: TaxBuckets;
  /** Per-category balances (read only). */
  accountBalance: AccountBalances;
  /** Portfolio-parented exclusion: caps the conversion source and tax-payment capacity to
   *  Retirement money. */
  nonRetirement: NonRetirementExclusion;
  /** The account parts the conversion and its tax move, their balances and basis. */
  parts: ConversionParts;
  /** This year's household RMD-smoothing minimum (`computeRmdSmoothingTargets`). When positive it
   *  runs even with `enableRothConversions` off and may raise the target rate up to
   *  `rmdSmoothingMaxBracketTarget`; a conversion rate of 0 still wins. */
  rmdSmoothingTarget?: number;
  /** The rate smoothing may raise the target to; resolved whenever `rmdSmoothingTarget` is. */
  rmdSmoothingMaxBracketTarget?: number;
  /** The whole tax and its sale's gains (`conversionTaxOnTop`); absent, the ordinary tax alone. */
  taxTerms?: ConversionTaxTerms;
}

interface RothConversionResult {
  rothConversionAmount: number;
  /** All the tax the conversion adds to the year (`taxTerms`'), or its income's tax alone. */
  rothConversionTaxCost: number;
  /** The year's taxable benefits with the conversion and its tax sale's gains. */
  taxableSSWithConversion: number;
  /** Part of a positive `rmdSmoothingTarget` not converted this year (ceiling, IRMAA cap or
   *  balance ran out). Set only when a target was supplied. */
  rmdSmoothingShortfall?: number;
  /** True when the IRMAA cap (`irmaa`) reduced this year's conversion; absent
   *  otherwise. Reporting only, no numeric effect. */
  rothConversionIrmaaCapped?: boolean;
}

/** Perform Roth conversions: move Traditional → Roth to fill remaining bracket
 *  room, the tax paid from brokerage, on the account parts only; the settled
 *  point after it gives the categories and the tax buckets. */
export function performRothConversion(
  input: RothConversionInput,
): RothConversionResult {
  const {
    enableRothConversions,
    taxBrackets,
    taxMultiplier,
    standardDeduction,
    totalTraditionalWithdrawal,
    socialSecurity: { taxable: taxableSS },
    rothTaxableGrowth,
    balances,
    accountBalance,
    nonRetirement,
    parts,
    rmdSmoothingTarget,
    rmdSmoothingMaxBracketTarget,
  } = input;
  // The isOverflowTarget category (brokerage today): the tax's capacity gate and payer.
  const overflowCat = getAllCategories().find((c) => isOverflowTarget(c));
  // Smoothing is its own reason to proceed (no enableRothConversions needed);
  // `zero()` carries rmdSmoothingShortfall on every early return.
  const smoothingActive = (rmdSmoothingTarget ?? 0) > 0;
  // Set at the IRMAA-cliff clamp below; `zero()` carries it on every later early
  // return (a conversion clamped to exactly $0 of headroom exits through it).
  let irmaaCapped = false;
  // A conversion raises provisional income: the benefits it makes taxable are its income too.
  const income = conversionIncome(input);
  const zero = (): RothConversionResult => ({
    rothConversionAmount: 0,
    rothConversionTaxCost: 0,
    taxableSSWithConversion: taxableSS,
    ...(smoothingActive ? { rmdSmoothingShortfall: rmdSmoothingTarget } : {}),
    ...(irmaaCapped ? { rothConversionIrmaaCapped: true } : {}),
  });

  if (
    (!enableRothConversions && !smoothingActive) ||
    !taxBrackets ||
    taxBrackets.length === 0 ||
    balances.preTax <= 0
  ) {
    return zero();
  }

  // A conversion rate of 0 is off (conversionOff); smoothing never overrides it.
  const configTarget = input.rothConversionTarget;
  if (conversionOff(configTarget)) return zero();

  // This year's taxable income (wages, Traditional withdrawals, taxable SS,
  // non-qualified Roth growth): the room and any smoothing target size from it.
  const yearTaxableIncome =
    input.wages + totalTraditionalWithdrawal + taxableSS + rothTaxableGrowth;

  const conversionRoom = conversionRoomFor({
    enableRothConversions,
    configTarget,
    rothBracketTarget: input.rothBracketTarget,
    yearTaxableIncome,
    income,
    taxBrackets,
    standardDeduction,
    rmdSmoothingTarget,
    rmdSmoothingMaxBracketTarget,
  });
  if (conversionRoom == null || conversionRoom <= 0) return zero();

  // Cap at the Retirement-parented Traditional balance.
  const retirementOnlyPreTax = convertiblePreTax(
    balances,
    accountBalance,
    nonRetirement,
  );
  let conversion = roundToCents(
    Math.min(conversionRoom, Math.max(0, retirementOnlyPreTax)),
  );

  // IRMAA-aware cap: the conversion's MAGI, with its benefits and its tax sale's gains, stays below
  // the next cliff.
  const { taxTerms } = input;
  const tables = { taxBrackets, taxMultiplier, standardDeduction };
  const pricing = { yearTaxableIncome, tables, income };
  const cap = irmaaConversionCap(input, conversion, pricing);
  conversion = cap.conversion;
  irmaaCapped = cap.capped;
  if (conversion <= 0) return zero();

  // The tax is paid from Retirement brokerage money only, never Traditional or Roth; a short brokerage
  // shrinks the conversion. Brokerage is the one after-tax category: a second needs its own exclusion.
  const retirementOnlyAfterTax = overflowCat
    ? roundToCents(balances.afterTax - nonRetirement.total[overflowCat])
    : balances.afterTax;
  const paid = conversionTaxPaid(
    yearTaxableIncome,
    conversion,
    retirementOnlyAfterTax,
    tables,
    income,
    taxTerms?.tax,
  );
  if (paid.conversion <= 0) return zero();
  conversion = paid.conversion;
  const taxCostOfConversion = paid.tax;
  const saleGains = taxTerms ? taxTerms.saleGainsOf(taxCostOfConversion) : 0;

  // Traditional → Roth on each category's parts, by Retirement-only balance;
  // the tax from the overflow category's parts, each at its own basis.
  debitConvertedParts(
    parts,
    conversionCategoryShares(accountBalance, conversion, nonRetirement),
  );
  if (overflowCat)
    payConversionTaxFromParts(parts, overflowCat, taxCostOfConversion);

  return {
    rothConversionAmount: conversion,
    rothConversionTaxCost: taxCostOfConversion,
    taxableSSWithConversion: income.taxableSS(conversion + saleGains),
    ...(smoothingActive
      ? {
          rmdSmoothingShortfall: roundToCents(
            Math.max(0, rmdSmoothingTarget! - conversion),
          ),
        }
      : {}),
    ...(irmaaCapped ? { rothConversionIrmaaCapped: true } : {}),
  };
}
