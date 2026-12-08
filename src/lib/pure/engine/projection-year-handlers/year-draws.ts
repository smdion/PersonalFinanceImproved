/** The decumulation year's draw: routed, then followed to each account. */
import { cloneAccountBalances } from "../balance-utils";
import { routeRmdFirst } from "../withdrawal-routing/rmd-first";
import { deriveBasisRankingInputs } from "../withdrawal-cost-ranking";
import { conversionRoutingInputs } from "../conversion-room";
import { ordinaryOf } from "../draw-cost";
import { drawFromParts, rothOwnersOf } from "../individual-accounts/draw-parts";
import type { enforceYearRmd } from "./rmd-step";
import type { DecumulationSlot } from "../types/routing";
import type {
  DrawNeed,
  DrawYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The year's target withdrawal routed across accounts by the configured
 *  mode, through the dispatch the solver's estimate shares. */
export function routeYearDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DrawYear,
  need: DrawNeed,
  rmdFloor: readonly DecumulationSlot[],
) {
  const { indAccounts, indKey } = ctx;
  const { filingStatus } = ctx.input;
  const { accountBalance, balances, indBasis, indBalance } = state;
  const { year, taxRates, config, eligibility, retirementBasisRatio } =
    thisYear;
  const { nonRetirement } = thisYear.setup;
  const { grownTaxBrackets, grownLtcgBrackets, grownStandardDeduction } =
    thisYear.tables;
  const { targetWithdrawal, taxEstimate, pay } = need;
  // A copy of the balances routing reads: the year's pre-withdrawal row.
  const preWithdrawalAcctBal = cloneAccountBalances(accountBalance);

  // routeRmdFirst is the routing the solver's estimate shares, so a mode's
  // rule can't differ between them; its ranking inputs are derived the same way.
  const rankingInputs = deriveBasisRankingInputs({
    brokerageBasisRatio: retirementBasisRatio,
    indBasis,
    indAccounts,
    indKey,
    indBalance,
    year,
  });

  // The conversion's target, opt-out and source, resolved once for the routing
  // reservation and the conversion that runs later.
  const conversion = conversionRoutingInputs(config, taxRates, [
    balances,
    accountBalance,
    nonRetirement,
  ]);
  const resolvedConversionTarget = conversion.conversionTarget;
  const routeResult = routeRmdFirst(
    rmdFloor,
    targetWithdrawal,
    config,
    accountBalance,
    {
      taxBrackets: grownTaxBrackets,
      // The year's override, else the plan's default: a rate, so not grown.
      rothBracketTarget: config.rothBracketTarget ?? taxRates.rothBracketTarget,
      ...conversion,
      taxableSS: ordinaryOf(pay) + taxEstimate.taxableSS,
      ssIncome: { gross: thisYear.ssIncome, otherIncome: ordinaryOf(pay) },
      filingStatus,
      ltcgBrackets: grownLtcgBrackets,
      ranking: rankingInputs,
      standardDeduction: grownStandardDeduction,
      discretionaryWithdrawalOrder: config.discretionaryWithdrawalOrder,
      taxMultiplier: taxRates.taxMultiplier,
    },
    eligibility,
    nonRetirement,
  );

  const {
    slots,
    warnings: routeWarnings,
    unmetNeed: routedUnmetNeed,
    penaltyAvoidedShortfall,
    nonRetirementShortfall,
  } = routeResult;

  return {
    preWithdrawalAcctBal,
    resolvedConversionTarget,
    routeResult,
    slots,
    routeWarnings,
    routedUnmetNeed,
    penaltyAvoidedShortfall,
    nonRetirementShortfall,
  };
}

/** The routed draw followed to each account (`drawFromParts`, each RMD's pins kept) on copies. */
export function distributeYearDraws(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DrawYear,
  flow: {
    route: ReturnType<typeof routeYearDraw>;
    rmd: Pick<ReturnType<typeof enforceYearRmd>, "ownerRmd">;
  },
) {
  const { indAccounts: accounts, indKey: keyOf } = ctx;
  const { indBalance: balances, indBasis: rothBasis } = state;
  const rothOwners = rothOwnersOf(accounts, keyOf);
  const parts = { accounts, keyOf, balances, rothBasis, rothOwners };
  const { warnings, ...drawn } = drawFromParts(
    { ...parts, brokerageBasis: state.brokBasis },
    {
      slots: flow.route.slots,
      eligibility: thisYear.eligibility,
      pins: flow.rmd.ownerRmd?.pins,
      year: thisYear.year,
    },
  );
  flow.route.routeWarnings.push(...warnings);
  return drawn;
}
