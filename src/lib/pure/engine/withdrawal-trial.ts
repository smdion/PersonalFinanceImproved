/** One solver trial: a withdrawal's cost through the real year's routing and pricing. */
import type { DecumulationSlot, ResolvedDecumulationConfig } from "./types";
import type {
  AccountBalances,
  TaxBuckets,
  EnginePart,
} from "../accounts/account-balances.types";
import { ordinaryOf, stackedDrawCost, type IncomeBeside } from "./draw-cost";
import { roundToCents } from "../../utils/math";
import { cloneAccountBalances } from "./balance-utils";
import { computeTaxFromSlots, type WithholdingBracket } from "./tax-estimation";
import { routeRmdFirst } from "./withdrawal-routing/rmd-first";
import { deriveBasisRankingInputs } from "./withdrawal-cost-ranking";
import { conversionRoutingInputs } from "./conversion-room";
import type {
  EligibilityRecord,
  NonRetirementExclusion,
} from "@/lib/pure/accounts/eligibility";
import { distributeWithdrawals } from "./individual-accounts/withdrawals";
import { depleteIndividualBasis } from "./individual-accounts/ledger";
import type { IndKeyFn } from "@/lib/pure/accounts/account-part";
import { splitRothWithdrawalForTax } from "@/lib/pure/tax/roth-distribution-tax";
import type { RothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import { computeEarlyWithdrawalPenalty } from "@/lib/pure/accounts/early-withdrawal-penalty";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";

/** Input for the convergence estimation. */
export interface TaxEstimationInput {
  /** After-tax spending need (expenses - SS income). Ignored when
   *  `fixedGrossWithdrawal` is set. */
  afterTaxNeed: number;
  /** A portfolio-sized strategy's amount with Social Security on top: the
   *  gross withdrawal is fixed (no solving), and the after-tax need it
   *  delivers is derived from it (`derivedAfterTaxNeed`). */
  fixedGrossWithdrawal?: number;
  /** Social Security income for this year */
  ssIncome: number;
  /** The year's income beside the draw: routed and priced under it; the draw pays the tax it adds. */
  pay: IncomeBeside;
  /** Social Security beyond this year's spending; it pays the year's tax first
   *  and is never banked past that. 0 in a `fixedGrossWithdrawal` year. */
  ssSurplus: number;
  /** Filing status for SS taxation thresholds */
  filingStatus: ReturnFilingStatus | null | undefined;
  /** Resolved decumulation config for this year */
  config: ResolvedDecumulationConfig;
  /** Tax rate configuration from decumulation defaults */
  taxRates: {
    grossUpForTaxes?: boolean;
    traditionalFallbackRate: number;
    roth: number;
    hsa: number;
    brokerage: number;
    taxBrackets?: WithholdingBracket[];
    rothBracketTarget?: number;
    /** See RouteBracketInfo.conversionTarget's docblock (withdrawal-routing/types.ts). */
    rothConversionTarget?: number;
    taxMultiplier?: number;
    ltcgBrackets: Record<string, { threshold: number | null; rate: number }[]>;
    enableRothConversions?: boolean;
    /** Household's annual standard deduction; see
     *  `RouteBracketInfo.standardDeduction`. Must reach the router. */
    standardDeduction?: number;
  };
  /** Current balances by tax bucket */
  balances: TaxBuckets;
  /** Current per-account balances */
  accountBalance: AccountBalances;
  /** Every account's balance, Portfolio-parented included: the pool the target
   *  never exceeds. The search stops sooner, at what the router can reach;
   *  routing records the rest as `nonRetirementShortfall`. */
  totalBalance: number;
  /** The year's `retirementBrokerageBasisRatio`, the one the real year prices
   *  with, read as the real year reads it (omitted: see that function). */
  brokerageBasisRatio?: number;
  /** This year's withdrawal eligibility, passed to `routeRmdFirst`. Must be the
   *  record the real year passes, or the estimate's slot mix differs. */
  eligibility?: EligibilityRecord;
  /** This year's Portfolio-parented exclusion, passed to `routeRmdFirst`. Must be
   *  the record the real year passes, like `eligibility`. */
  nonRetirement: NonRetirementExclusion;
  /** Each RMD's Traditional draw by category, routed first, as the real year's. */
  rmdFloor: readonly DecumulationSlot[];
  /** The account parts, for Roth growth-vs-basis taxability and the penalty,
   *  drawn as the real year does against cloned maps (never mutated). */
  indAccounts: EnginePart[];
  indKey: IndKeyFn;
  indBalance: Map<string, number>;
  indBasis: Map<string, RothBasisState>;
  /** Projected calendar year: Roth qualification's age gate. */
  year: number;
}

/** Cost (tax + penalty) of withdrawing exactly `trialWithdrawal`, through the real year's
 *  pipeline (routeRmdFirst → … → computeTaxFromSlots) on cloned balances; every trial's. */
function evaluateCost(
  trialWithdrawal: number,
  laggedTaxableSS: number,
  input: TaxEstimationInput,
) {
  const {
    config,
    taxRates,
    balances,
    accountBalance,
    eligibility,
    nonRetirement,
    indAccounts,
    indKey,
    indBalance,
    indBasis,
    year,
    filingStatus,
  } = input;

  const clonedAccountBalance = cloneAccountBalances(accountBalance);
  // The real year's ranking inputs; no magiBeforeThisDraw: routing's own default.
  const rankingInputs = deriveBasisRankingInputs({
    brokerageBasisRatio: input.brokerageBasisRatio,
    indBasis,
    indAccounts,
    indKey,
    indBalance,
    year,
  });
  const beside = ordinaryOf(input.pay);
  const routeResult = routeRmdFirst(
    input.rmdFloor,
    trialWithdrawal,
    config,
    clonedAccountBalance,
    {
      taxBrackets: taxRates.taxBrackets,
      // The year's resolved (possibly per-year) value, as the real router reads it.
      rothBracketTarget: config.rothBracketTarget ?? taxRates.rothBracketTarget,
      // Same rule and reason: the conversion's own rate, opt-out and source.
      ...conversionRoutingInputs(config, taxRates, [
        balances,
        accountBalance,
        nonRetirement,
      ]),
      taxableSS: beside + laggedTaxableSS,
      ssIncome: { gross: input.ssIncome, otherIncome: beside },
      filingStatus,
      ltcgBrackets: taxRates.ltcgBrackets,
      ranking: rankingInputs,
      // Passed as the real router passes it (same rule as above).
      standardDeduction: taxRates.standardDeduction,
      discretionaryWithdrawalOrder: config.discretionaryWithdrawalOrder,
      taxMultiplier: taxRates.taxMultiplier,
    },
    eligibility,
    nonRetirement,
  );
  const clonedIndBalance = new Map(indBalance);
  const clonedIndBasis = new Map(indBasis);
  const preWithdrawalIndBalance = new Map(clonedIndBalance);
  const { decumulationIndWithdrawal } = distributeWithdrawals(
    routeResult.slots,
    indAccounts,
    indKey,
    clonedIndBalance,
    eligibility,
  );
  const basisDraws = depleteIndividualBasis({
    indAccounts,
    indKey,
    indBasis: clonedIndBasis,
    preWithdrawalBalance: preWithdrawalIndBalance,
    withdrawals: decumulationIndWithdrawal,
  });
  const rothTaxableGrowth = splitRothWithdrawalForTax({
    accounts: indAccounts.map((ia) => ({
      indKey: indKey(ia),
      ownerBirthYear: ia.ownerBirthYear,
    })),
    draws: basisDraws,
    year,
  }).taxableGrowth;
  const iterPenaltyCost = eligibility
    ? computeEarlyWithdrawalPenalty({
        exposure: eligibility,
        withdrawnByKey: decumulationIndWithdrawal,
      }).penaltyCost
    : 0;
  // Routing read the caller's taxable SS (bracket caps only); the cost uses this
  // trial's own share, stacked on the wages, as the year's settlement prices it.
  const cost = stackedDrawCost({
    price: (besideDraw) =>
      computeTaxFromSlots({
        slots: routeResult.slots,
        taxableSS: besideDraw,
        balances,
        brokerageBasisRatio: input.brokerageBasisRatio,
        taxRates,
        filingStatus,
        rothTaxableGrowth,
        penaltyCost: iterPenaltyCost,
      }),
    pay: input.pay,
    ssIncome: input.ssIncome,
    firstTaxableSS: laggedTaxableSS,
    filingStatus,
    ssSurplus: input.ssSurplus,
  });
  const { taxableSS } = cost;
  return {
    taxCost: cost.taxCost,
    taxableSS,
    penaltyCost: cost.penaltyCost,
    totalCost: cost.totalCost,
    netCost: cost.netCost,
    // What the router couldn't deliver of this trial amount (account caps,
    // exclusion, or genuine balance exhaustion). The loop below grosses up
    // what IS delivered and stops once a larger trial delivers no more.
    routedUnmet: roundToCents(routeResult.unmetNeed ?? 0),
    // The taxable share routing's caps saw (the caller's lagged figure).
    routedWithSS: laggedTaxableSS,
  };
}

/** Rounds of the routing fixed point and how close (dollars) the routed share
 *  must come to the priced one. Short of it costs routing quality, never
 *  correctness: the real year routes with the accepted trial's figure. */
const SS_ROUTING_ROUNDS = 6;
const SS_ROUTING_TOLERANCE = 1;

/**
 * `evaluateCost` with routing's bracket caps reading W's own taxable SS, which
 * itself depends on the Traditional draw. Iterates on the average of routed and
 * priced shares (plain substitution oscillates: slope near -1).
 */
export function evaluateAtOwnSS(
  W: number,
  seedSS: number,
  input: TaxEstimationInput,
) {
  let e = evaluateCost(W, seedSS, input);
  for (
    let round = 0;
    round < SS_ROUTING_ROUNDS &&
    Math.abs(e.taxableSS - e.routedWithSS) > SS_ROUTING_TOLERANCE;
    round++
  )
    e = evaluateCost(W, (e.taxableSS + e.routedWithSS) / 2, input);
  return e;
}
