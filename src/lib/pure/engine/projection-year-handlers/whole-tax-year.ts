/** A year's income as the whole tax year later years read, and its record. */
import { roundToCents, safeDivide, sumBy } from "../../../utils/math";
import { MONTHS_PER_YEAR } from "../../../constants";
import { taxableSSFor } from "../tax-estimation";
import { yearlyDraw, yearlyRate } from "../yearly-rate";
import type { ConversionYear } from "../conversion-income";
import { premiumYearHasEnrollee } from "../conversion-irmaa-cap";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";
import type { YearIncome } from "@/lib/pure/tax/year-income";
import type { ProjectionInput } from "../types/projection-result";
import type { WorkPay } from "./work-pay";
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

/** A split year's earner (UD-02): their work months' `pay`, those `months`, and the months
 *  `before` the plan they worked, from their first job's start when it is in the year. */
export type YearEarner = { pay: number; months: number; before: number };

/** The plan's part of the year (year 0's months left; else 1), its work months' earners (UD-02;
 *  absent with none), the Traditional money an RMD drew beyond the routed draw, and the Portfolio
 *  parts' RMD beside the draw: both whole. */
export type YearPart = {
  share: number;
  earners?: readonly YearEarner[];
  rmdAdded: number;
  portfolioRmd: number;
};

/** The priced retirement year's streams the income reads (DecumulationFlow's). */
type PricedFlow = {
  need: { pay: Pick<WorkPay, "onRow"> };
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
  flow: Omit<PricedFlow, "need">,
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
 *  passes as it is), its work months' earners, and the RMD money a whole year keeps
 *  as it is: the routed draw's top-up and the Portfolio-parented parts' RMD. */
const retiredPart = (
  { input }: Pick<ProjectionContext, "input">,
  { setup }: Pick<DecumulationYear, "setup">,
  flow: Pick<PricedFlow, "need" | "rmd" | "priced">,
): YearPart => ({
  share: setup.planShare,
  ...(setup.workShare > 0 && {
    earners: yearEarners(input, setup, flow.need.pay.onRow.workPay),
  }),
  rmdAdded: flow.rmd.rmdAdded,
  portfolioRmd: flow.priced.cost.pay.portfolioRmd,
});

/** Each earner of a split year's work months: their pay (one earner's is the household's when
 *  each one's isn't tracked), their months, and the months before the plan they worked. */
function yearEarners(
  input: Pick<ProjectionInput, "retirementYearJobStarts">,
  setup: Pick<DecumulationYear["setup"], "planShare" | "workMonths">,
  workPay: { total: number; byPerson?: Record<number, number> } | undefined,
): YearEarner[] {
  if (!workPay) return [];
  const planStart = Math.round(MONTHS_PER_YEAR * (1 - setup.planShare));
  return Object.entries(setup.workMonths ?? {}).map(([id, months]) => {
    // Absent: at work from before the year, so every month before the plan was worked.
    const idle = input.retirementYearJobStarts?.[Number(id)];
    return {
      pay: workPay.byPerson?.[Number(id)] ?? workPay.total,
      months,
      before: idle === undefined ? planStart : Math.max(0, planStart - idle),
    };
  });
}

/** A retirement year's whole tax year (`income`, its own cliff checks read it) and its IRMAA tax
 *  year, both recorded for later years. A year with no whole year records none, and its own
 *  checks read its months left. */
export function recordRetiredTaxYear(
  ctx: Pick<ProjectionContext, "input">,
  state: Pick<ProjectionLoopState, "incomeHistory" | "irmaaTaxYears">,
  thisYear: Pick<DecumulationYear, "year" | "setup">,
  flow: Pick<PricedFlow, "need" | "rmd" | "priced"> & {
    repriced: { income: YearIncome };
  },
) {
  const { income } = flow.repriced;
  const part = retiredPart(ctx, thisYear, flow);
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
  const part = retiredPart({ input }, thisYear, flow);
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

/** A split year 0's whole tax year: each earner's part of the wages (by pay) runs at their own
 *  work months' rate over the months before the plan they worked; its draws, gains and benefits
 *  stand as they are; taxable Social Security re-derived on the wages (Pub 915). */
function workedBeforePlan(
  income: YearIncome,
  earners: readonly YearEarner[],
  filingStatus: ReturnFilingStatus | null | undefined,
): YearIncome {
  const paid = sumBy(earners, (e) => e.pay);
  const worked = sumBy(earners, (e) =>
    safeDivide(e.pay * (e.before + e.months), e.months, 0),
  );
  const wages = roundToCents(safeDivide(income.wages * worked, paid, 0));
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
  { share, earners, rmdAdded, portfolioRmd }: YearPart,
  filingStatus: ReturnFilingStatus | null | undefined,
): YearIncome | undefined {
  if (share >= 1) return income;
  if (earners) return workedBeforePlan(income, earners, filingStatus);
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
