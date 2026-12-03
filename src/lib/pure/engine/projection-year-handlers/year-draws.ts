/** The decumulation year's draw: routed, then followed to each account. */
import { cloneAccountBalances } from "../balance-utils";
import { followDraws } from "../brokerage-basis";
import { routeRmdFirst } from "../withdrawal-routing/rmd-first";
import { deriveBasisRankingInputs } from "../withdrawal-cost-ranking";
import { conversionRoutingInputs } from "../conversion-room";
import { ordinaryOf } from "../draw-cost";
import { depleteIndividualBasis } from "../individual-accounts/ledger";
import { distributeWithdrawals } from "../individual-accounts/withdrawals";
import type { enforceYearRmd } from "./rmd-step";
import type { yearNeed } from "./year-need";
import type { YearStart } from "./year-start";
import { splitRothWithdrawalForTax } from "@/lib/pure/tax/roth-distribution-tax";
import { computeEarlyWithdrawalPenalty } from "@/lib/pure/accounts/early-withdrawal-penalty";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The year's target withdrawal routed across accounts by the configured
 *  mode, through the dispatch the solver's estimate shares. */
export function routeYearDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  need: ReturnType<typeof yearNeed>,
  rmdFloor: YearStart["rmdFloor"],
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

/** The routed draw followed to each account (RMD pins kept), its Roth basis
 *  drawn, the Roth growth's taxable share, and any early-withdrawal penalty. */
export function distributeYearDraws(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: {
    route: ReturnType<typeof routeYearDraw>;
    rmd: ReturnType<typeof enforceYearRmd>;
  },
) {
  const { indAccounts, indKey } = ctx;
  const { year, eligibility } = thisYear;
  const { slots, routeWarnings } = flow.route;
  const { ownerRmd } = flow.rmd;
  // Copies: drawn before tax, landed by settleYearDraws.
  const indBalance = new Map(state.indBalance);
  const brokBasis = new Map(state.brokBasis);
  const indBasis = new Map(state.indBasis);
  const drawn = followDraws(indAccounts, indKey, indBalance, brokBasis, () =>
    distributeWithdrawals(
      slots,
      indAccounts,
      indKey,
      indBalance,
      eligibility,
      ownerRmd?.pins,
    ),
  );
  const { decumulationIndWithdrawal } = drawn;
  routeWarnings.push(...drawn.warnings);
  const basisDraws = depleteIndividualBasis({
    indAccounts,
    indKey,
    indBasis,
    preWithdrawalBalance: state.indBalance,
    withdrawals: decumulationIndWithdrawal,
  });

  // The Roth growth's taxable share from this year's basis draws (owner
  // under 59 1/2; a joint account counts as qualified).
  const rothTaxSplit = splitRothWithdrawalForTax({
    accounts: indAccounts.map((ia) => ({
      indKey: indKey(ia),
      ownerBirthYear: ia.ownerBirthYear,
    })),
    draws: basisDraws,
    year,
  });

  // The penalty on what was actually drawn: 0 when routing kept penalized
  // money out (the default), priced whatever the reason otherwise.
  const earlyWithdrawalPenalty = eligibility
    ? computeEarlyWithdrawalPenalty({
        exposure: eligibility,
        withdrawnByKey: decumulationIndWithdrawal,
      })
    : { penaltyCost: 0, penalizedAmount: 0, byKey: new Map() };

  return {
    decumulationIndWithdrawal,
    basisDraws,
    rothTaxSplit,
    earlyWithdrawalPenalty,
    ledger: { indBalance, brokBasis, indBasis },
  };
}
