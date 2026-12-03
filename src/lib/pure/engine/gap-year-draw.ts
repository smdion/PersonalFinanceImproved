/**
 * Withdrawals in a year a job-holder isn't working: spending − (pay + SS − contributions − tax),
 * sized, routed and followed to each account by the retirement year's draw. RMDs before the
 * plan's withdrawal year are not modelled; a year with one due says so.
 */
import type { GapYearDraw } from "./types/gap-year-draw";
import type { GapYearNeed } from "./gap-year-need";
import { roundToCents, sumBy } from "../../utils/math";
import { SHORTFALL_MATERIALITY } from "../../constants";
import { resolveDecumulationConfig } from "./override-resolution";
import { scopedBalances } from "./balance-utils";
import { computeTaxFromSlots } from "./tax-estimation";
import { floorParts } from "./category-slices";
import { retirementBrokerageBasisRatio } from "./brokerage-basis";
import {
  computeNonRetirementExclusion,
  computeWithdrawalEligibility,
} from "@/lib/pure/accounts/eligibility";
import type { BasisDraw } from "@/lib/pure/accounts/roth-basis-tracking";
import type { EligibilityRecord } from "@/lib/pure/accounts/eligibility";
import type {
  DrawYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./projection-year-handlers/types";
import type { IncomeBesideWages } from "@/lib/pure/tax/year-income";
import { stackedDrawCost } from "./draw-cost";
import { estimateYearDraw } from "./projection-year-handlers/draw-estimate";
import {
  distributeYearDraws,
  routeYearDraw,
} from "./projection-year-handlers/year-draws";

/** Each account's part of the draw, for the year's account rows. Not on
 *  the year row itself (Maps don't serialize). */
export type GapYearAccounts = {
  withdrawal: Map<string, number>;
  draws: Map<string, BasisDraw>;
  /** Each Roth part's taxable growth (`splitRothWithdrawalForTax`). */
  rothTax: Map<string, { taxableGrowth: number }>;
  eligibility: EligibilityRecord | undefined;
};

/** A gap year's draw, its accounts, and its income beside wages (the draw's
 *  streams and the year's Social Security) as its IRMAA tax year reads it. */
export type GapYearRun = {
  draw: GapYearDraw;
  accounts: GapYearAccounts | null;
  income: IncomeBesideWages;
};

/** Below this a gap or retirement year counts as funded: rounding, not a
 *  shortfall (SHORTFALL_MATERIALITY). */
export function shortfallFloor(need: number): number {
  const { minimum, shareOfNeed } = SHORTFALL_MATERIALITY;
  return Math.max(minimum, need * shareOfNeed);
}

/** Whether a gap year's unmet need is a shortfall: at or over its floor.
 *  A retirement year's test is `unmetNeedMaterial`. */
export function gapUnmetNeedMaterial(
  gap: Pick<GapYearDraw, "need" | "unmetNeed">,
): boolean {
  return gap.unmetNeed >= shortfallFloor(gap.need);
}

export function runGapYearDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  sized: GapYearNeed,
): GapYearRun {
  const { year, need, figures, wages, taxOnIncome } = sized;
  const { filingStatus } = ctx.input;
  const noDraw = {
    need,
    withdrawal: 0,
    taxCost: 0,
    unmetNeed: 0,
    spendingCut: 0,
    ...figures,
    slots: [],
    warnings: [],
  };
  const undrawn = { accounts: null, income: besideWages(sized) };
  if (need < shortfallFloor(need))
    return { draw: { ...noDraw, need: 0 }, ...undrawn };
  if (ctx.input.gapYearDraws === false)
    return { draw: { ...noDraw, spendingCut: need }, ...undrawn };

  // The pay's tax is its own; the draw pays the tax it adds.
  const pay = { wages, portfolioRmd: 0, taxAlone: taxOnIncome };
  const drawYear = gapDrawYear(ctx, state, sized);
  const taxEstimate = estimateYearDraw(ctx, state, drawYear, {
    afterTaxNeed: need,
    pay,
    ssSurplus: 0,
    rmdFloor: [],
  });
  const { targetWithdrawal } = taxEstimate;
  const route = routeYearDraw(
    ctx,
    state,
    drawYear,
    { targetWithdrawal, taxEstimate, pay },
    [],
  );
  const { slots, routeWarnings } = route;
  const drawn = distributeYearDraws(ctx, state, drawYear, {
    route,
    rmd: { ownerRmd: null },
  });
  const { tables, taxRates } = drawYear;
  const settled = stackedDrawCost({
    price: (besideDraw) =>
      computeTaxFromSlots({
        slots,
        taxableSS: besideDraw,
        balances: state.balances,
        taxRates: {
          ...taxRates,
          taxBrackets: tables.grownTaxBrackets,
          standardDeduction: tables.grownStandardDeduction,
          ltcgBrackets: tables.grownLtcgBrackets,
        },
        filingStatus,
        rothTaxableGrowth: drawn.rothTaxSplit.taxableGrowth,
        penaltyCost: drawn.earlyWithdrawalPenalty.penaltyCost,
        brokerageBasisRatio: drawYear.retirementBasisRatio,
      }),
    pay,
    ssIncome: figures.ssIncome,
    firstTaxableSS: taxEstimate.taxableSS,
    filingStatus,
    ssSurplus: 0,
  });
  // Each account's draw (on copies) lands.
  for (const [k, v] of drawn.ledger.indBalance) state.indBalance.set(k, v);
  for (const [k, v] of drawn.ledger.brokBasis) state.brokBasis.set(k, v);
  for (const [k, v] of drawn.ledger.indBasis) state.indBasis.set(k, v);
  floorParts(ctx, state);

  const withdrawal = roundToCents(sumBy(slots, (s) => s.withdrawal));
  const cost = settled.totalCost;
  const accounts: GapYearAccounts = {
    withdrawal: drawn.decumulationIndWithdrawal,
    draws: drawn.basisDraws,
    rothTax: drawn.rothTaxSplit.byKey,
    eligibility: drawYear.eligibility,
  };
  const draw: GapYearDraw = {
    need,
    withdrawal,
    taxCost: cost,
    unmetNeed: roundToCents(Math.max(0, need - (withdrawal - cost))),
    spendingCut: 0,
    ...figures,
    slots,
    warnings: [
      ...routeWarnings,
      ...[...ctx.rmdStartAgeByPerson.values()]
        .filter((p) => year - p.birthYear >= p.startAge)
        .slice(0, 1)
        .map(
          () =>
            `${year}: a required minimum distribution falls due before withdrawals start; the projection doesn't take it until then.`,
        ),
    ],
  };
  return { draw, accounts, income: besideWages(sized, settled) };
}

/** The gap year's facts as its draw reads them: the year's routing settings,
 *  eligibility and basis ratio, and its retirement money as the pool. */
function gapDrawYear(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  sized: GapYearNeed,
): DrawYear {
  const { input, indAccounts, indKey } = ctx;
  const { indBalance, indBasis, brokBasis } = state;
  const { year } = sized;
  const { decumulationDefaults } = input;
  const nonRetirement = computeNonRetirementExclusion(
    indAccounts,
    indBalance,
    indKey,
  );
  const pool = scopedBalances(state.balances, nonRetirement);
  return {
    year,
    config: resolveDecumulationConfig(
      year,
      decumulationDefaults,
      ctx.sortedDecumulationOverrides,
    ),
    eligibility: ctx.holdsRealAccount
      ? computeWithdrawalEligibility({
          year,
          indAccounts,
          indBalance,
          indKey,
          indBasis,
        })
      : undefined,
    // A gap year doesn't convert, and its draw always pays its own tax.
    taxRates: {
      ...decumulationDefaults.distributionTaxRates,
      enableRothConversions: false,
      grossUpForTaxes: true,
    },
    tables: sized.tables,
    ssIncome: sized.figures.ssIncome,
    retirementBasisRatio: retirementBrokerageBasisRatio(
      indAccounts,
      indKey,
      indBalance,
      brokBasis,
    ),
    setup: { nonRetirement, totalBalance: pool.allAccountsBalance },
  };
}

/** The year's income beside wages: the draw's Traditional draws, taxable
 *  Roth growth and gains, as its tax is priced, and its Social Security. */
function besideWages(
  sized: GapYearNeed,
  drawn?: {
    priced: ReturnType<typeof computeTaxFromSlots>;
    taxableSS: number;
  },
): IncomeBesideWages {
  const gross = sized.figures.ssIncome;
  if (!drawn)
    return {
      traditionalDraws: 0,
      rothTaxableGrowth: 0,
      realizedGains: 0,
      socialSecurity: { gross, taxable: sized.taxableSsOn(sized.wages) },
    };
  const { priced, taxableSS } = drawn;
  return {
    traditionalDraws: priced.totalTraditionalWithdrawal,
    rothTaxableGrowth: priced.rothTaxableGrowth,
    realizedGains: priced.brokerageGainsPortion,
    socialSecurity: { gross, taxable: taxableSS },
  };
}
