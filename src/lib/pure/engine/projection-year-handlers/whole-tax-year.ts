/** A year's income as the whole tax year later years read, and its record. */
import { roundToCents } from "../../../utils/math";
import { taxableSSFor } from "../tax-estimation";
import { yearlyDraw, yearlyRate } from "../yearly-rate";
import type { ConversionYear } from "../conversion-income";
import { premiumYearHasEnrollee } from "../conversion-irmaa-cap";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";
import type { YearIncome } from "@/lib/pure/tax/year-income";
import {
  irmaaTaxYear,
  recordIrmaaTaxYear,
  type IrmaaTaxYear,
} from "./irmaa-lookback";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The plan's part of the year (year 0's months left; else 1), its work months' part (UD-02; 0
 *  if none), the Traditional money an RMD drew beyond the routed draw, and the Portfolio parts'
 *  RMD beside the draw: both whole. */
export type YearPart = {
  share: number;
  workShare?: number;
  rmdAdded: number;
  portfolioRmd: number;
};

/** The priced retirement year's streams the income reads (DecumulationFlow's). */
type PricedFlow = {
  rmd: { totalTraditionalWithdrawal: number; rmdAdded: number };
  priced: {
    cost: { pay: { wages: number; portfolioRmd: number } };
    taxFromSlots: { rothTaxableGrowth: number };
    taxableSS: number;
  };
  parts: { brokerageGainsPortion: number };
};

/** A conversion and the year's taxable benefits with it (performRothConversion's). */
type Converted = {
  rothConversionAmount: number;
  taxableSSWithConversion: number;
};

/** The year's income as priced, by stream, with its conversion and the
 *  benefits it makes taxable: what its MAGI readings and the year's history read. */
export function pricedYearIncome(
  thisYear: Pick<DecumulationYear, "ssIncome">,
  flow: PricedFlow,
  conversion: Converted,
): YearIncome {
  return {
    wages: flow.priced.cost.pay.wages,
    traditionalDraws:
      flow.rmd.totalTraditionalWithdrawal + flow.priced.cost.pay.portfolioRmd,
    rothTaxableGrowth: flow.priced.taxFromSlots.rothTaxableGrowth,
    rothConversions: conversion.rothConversionAmount,
    realizedGains: flow.parts.brokerageGainsPortion,
    socialSecurity: {
      gross: thisYear.ssIncome,
      taxable: conversion.taxableSSWithConversion,
    },
  };
}

/** A retirement year's part: its `planShare` (1 after year 0, so its income
 *  passes as it is), its `workShare`, and the RMD money a whole year keeps as
 *  it is: the routed draw's top-up and the Portfolio-parented parts' RMD. */
const retiredPart = (
  thisYear: Pick<DecumulationYear, "setup">,
  flow: Pick<PricedFlow, "rmd" | "priced">,
): YearPart => ({
  share: thisYear.setup.planShare,
  workShare: thisYear.setup.workShare,
  rmdAdded: flow.rmd.rmdAdded,
  portfolioRmd: flow.priced.cost.pay.portfolioRmd,
});

/** A retirement year's whole tax year (`income`, its own cliff checks read it) and its IRMAA tax
 *  year, both recorded for later years. A year with no whole year records none, and its own
 *  checks read its months left. */
export function recordRetiredTaxYear(
  ctx: Pick<ProjectionContext, "input">,
  state: Pick<ProjectionLoopState, "incomeHistory" | "irmaaTaxYears">,
  thisYear: Pick<DecumulationYear, "year" | "setup">,
  flow: Pick<PricedFlow, "rmd" | "priced"> & {
    repriced: { income: YearIncome };
  },
) {
  const { income } = flow.repriced;
  const part = retiredPart(thisYear, flow);
  const whole = wholeTaxYear(income, part, ctx.input.filingStatus);
  const { year } = thisYear;
  if (!whole) return { income, taxYear: irmaaTaxYear(year, income) };
  return { income: whole, taxYear: recordTaxYear(state, year, whole) };
}

/** Records any year's whole tax year for later years: its income history
 *  row (the next year's senior deduction) and its IRMAA tax year. */
export function recordTaxYear(
  state: Pick<ProjectionLoopState, "incomeHistory" | "irmaaTaxYears">,
  year: number,
  wholeYear: YearIncome,
): IrmaaTaxYear {
  state.incomeHistory.push(wholeYear);
  return recordIrmaaTaxYear(state.irmaaTaxYears, year, wholeYear);
}

/** A retirement year's priced income with `conversion` as a whole tax year;
 *  with none, its months left. */
function retiredTaxYear(
  { input }: Pick<ProjectionContext, "input">,
  thisYear: Pick<DecumulationYear, "setup" | "ssIncome">,
  flow: PricedFlow,
  conversion: Converted,
): YearIncome {
  const priced = pricedYearIncome(thisYear, flow, conversion);
  const part = retiredPart(thisYear, flow);
  return wholeTaxYear(priced, part, input.filingStatus) ?? priced;
}

/** The conversion's IRMAA cap terms, when on and someone is on Medicare in the premium year two
 *  years on (the only one that reads this year): its brackets and this year's record before the
 *  conversion, its whole tax year. */
export function irmaaCapTerms(
  ctx: Pick<ProjectionContext, "input">,
  thisYear: Pick<
    DecumulationYear,
    "setup" | "ssIncome" | "age" | "year" | "tables"
  >,
  flow: PricedFlow,
) {
  const { input } = ctx;
  const { age, year } = thisYear;
  const on =
    (input.irmaaAwareRothConversions ?? input.enableIrmaaAwareness) &&
    premiumYearHasEnrollee(input.perPersonBirthYears, age, year);
  if (!on) return undefined;
  const brackets = thisYear.tables.grownIrmaaBracketsForCap;
  return { brackets, year: irmaaCapYear(ctx, thisYear, flow) };
}

/** The year before its conversion as the conversion's IRMAA cap reads it:
 *  its whole tax year, the premium two years on reads that year's record. */
function irmaaCapYear(
  ctx: Pick<ProjectionContext, "input">,
  thisYear: Pick<DecumulationYear, "setup" | "ssIncome">,
  flow: PricedFlow,
): ConversionYear {
  const none = {
    rothConversionAmount: 0,
    taxableSSWithConversion: flow.priced.taxableSS,
  };
  const whole = retiredTaxYear(ctx, thisYear, flow, none);
  return {
    wages: whole.wages,
    totalTraditionalWithdrawal: whole.traditionalDraws,
    rothTaxableGrowth: whole.rothTaxableGrowth,
    brokerageGainsPortion: whole.realizedGains,
    socialSecurity: whole.socialSecurity,
    filingStatus: ctx.input.filingStatus,
  };
}

/** A split year 0's whole tax year: its months `before` the plan were worked, so its wages run
 *  at their work months' rate over them, and its draws, gains and benefits stand as they are;
 *  taxable Social Security re-derived on the wages (Pub 915). */
function workedBeforePlan(
  income: YearIncome,
  before: number,
  workShare: number,
  filingStatus: ReturnFilingStatus | null | undefined,
): YearIncome {
  const wages = roundToCents((income.wages * (before + workShare)) / workShare);
  const priced = {
    totalTraditionalWithdrawal: income.traditionalDraws,
    rothTaxableGrowth: income.rothTaxableGrowth,
    brokerageGainsPortion: income.realizedGains,
  };
  const { gross } = income.socialSecurity;
  const taxable = filingStatus
    ? taxableSSFor(gross, wages, priced, filingStatus, income.rothConversions)
    : income.socialSecurity.taxable;
  return { ...income, wages, socialSecurity: { gross, taxable } };
}

/** `income` as a whole tax year, the months before the plan run at its rate: draws, gains and
 *  Social Security ÷ `share`; an RMD, a conversion and wages (already a year's) as they are;
 *  taxable Social Security re-derived (Pub 915). With no months: a worked year's wages, else none. */
export function wholeTaxYear(
  income: YearIncome,
  { share, workShare = 0, rmdAdded, portfolioRmd }: YearPart,
  filingStatus: ReturnFilingStatus | null | undefined,
): YearIncome | undefined {
  if (share >= 1) return income;
  if (workShare > 0)
    return workedBeforePlan(income, 1 - share, workShare, filingStatus);
  if (share <= 0) return income.wages > 0 ? income : undefined;
  const rate = (amount: number) => roundToCents(yearlyRate(amount, share));
  const drawn = income.traditionalDraws - portfolioRmd;
  const traditionalDraws = roundToCents(
    yearlyDraw({
      totalWithdrawal: drawn,
      targetWithdrawal: drawn - rmdAdded,
      proRateFraction: share,
    }) + portfolioRmd,
  );
  const rothTaxableGrowth = rate(income.rothTaxableGrowth);
  const realizedGains = rate(income.realizedGains);
  const gross = rate(income.socialSecurity.gross);
  const priced = {
    totalTraditionalWithdrawal: traditionalDraws,
    rothTaxableGrowth,
    brokerageGainsPortion: realizedGains,
  };
  const { rothConversions } = income;
  const taxable = filingStatus
    ? taxableSSFor(gross, income.wages, priced, filingStatus, rothConversions)
    : rate(income.socialSecurity.taxable);
  return {
    wages: income.wages,
    traditionalDraws,
    rothConversions,
    rothTaxableGrowth,
    realizedGains,
    socialSecurity: { gross, taxable },
  };
}
