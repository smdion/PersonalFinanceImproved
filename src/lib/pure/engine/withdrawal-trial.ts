/** One solver trial: a withdrawal's cost through the real year's routing and pricing. */
import type { DecumulationSlot, ResolvedDecumulationConfig } from "./types";
import type {
  AccountBalances,
  TaxBuckets,
  EnginePart,
} from "../accounts/account-balances.types";
import { ordinaryOf, stackedDrawCost, type IncomeBeside } from "./draw-cost";
import { roundToCents } from "../../utils/math";
import { computeTaxFromSlots, type WithholdingBracket } from "./tax-estimation";
import { routeRmdFirst } from "./withdrawal-routing/rmd-first";
import type { RouteBracketInfo } from "./withdrawal-routing/types";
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
  /** After-tax spending need (expenses - SS income); ignored with `fixedGrossWithdrawal`. */
  afterTaxNeed: number;
  /** A portfolio-sized strategy's amount, Social Security on top: the gross withdrawal is
   *  fixed (no solving), and its after-tax need is derived (`derivedAfterTaxNeed`). */
  fixedGrossWithdrawal?: number;
  /** Social Security income for this year */
  ssIncome: number;
  /** The year's income beside the draw: routed and priced under it; the draw pays the tax it adds. */
  pay: IncomeBeside;
  /** SS beyond the year's spending: pays its tax first, never banked; 0 with a fixed withdrawal. */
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
    /** Annual standard deduction (`RouteBracketInfo.standardDeduction`); must reach the router. */
    standardDeduction?: number;
  };
  /** Current balances by tax bucket */
  balances: TaxBuckets;
  /** Current per-account balances */
  accountBalance: AccountBalances;
  /** Every account's balance, Portfolio-parented included: the pool the target never exceeds.
   *  The search stops at what the router reaches; the rest is `nonRetirementShortfall`. */
  totalBalance: number;
  /** The real year's `retirementBrokerageBasisRatio` (omitted: see that function). */
  brokerageBasisRatio?: number;
  /** This year's eligibility, the real year's record (or the estimate's slot mix differs). */
  eligibility?: EligibilityRecord;
  /** This year's Portfolio-parented exclusion, the real year's record, like `eligibility`. */
  nonRetirement: NonRetirementExclusion;
  /** Each RMD's Traditional draw by category, routed first, as the real year's. */
  rmdFloor: readonly DecumulationSlot[];
  /** The parts, for Roth taxability and the penalty, drawn on copies of the maps. */
  indAccounts: EnginePart[];
  indKey: IndKeyFn;
  indBalance: ReadonlyMap<string, number>;
  indBasis: ReadonlyMap<string, RothBasisState>;
  /** Projected calendar year: Roth qualification's age gate. */
  year: number;
}

/** A year's estimate input and what each of its trials reads unchanged, built once. */
export type SolverYear = {
  input: TaxEstimationInput;
  /** The routing input but the trial's own taxable SS. */
  bracket: Omit<RouteBracketInfo, "taxableSS">;
  beside: number;
  rothOwners: Parameters<typeof splitRothWithdrawalForTax>[0]["accounts"];
};

/** The year's routing inputs, as the real router reads them (no magiBeforeThisDraw:
 *  routing's own default). */
export function prepareSolverYear(input: TaxEstimationInput): SolverYear {
  const { config, taxRates, indAccounts, indKey } = input;
  const beside = ordinaryOf(input.pay);
  const bracket = {
    taxBrackets: taxRates.taxBrackets,
    // The year's resolved (possibly per-year) value, as the real router reads it.
    rothBracketTarget: config.rothBracketTarget ?? taxRates.rothBracketTarget,
    // Same rule and reason: the conversion's own rate, opt-out and source.
    ...conversionRoutingInputs(config, taxRates, [
      input.balances,
      input.accountBalance,
      input.nonRetirement,
    ]),
    ssIncome: { gross: input.ssIncome, otherIncome: beside },
    filingStatus: input.filingStatus,
    ltcgBrackets: taxRates.ltcgBrackets,
    ranking: deriveBasisRankingInputs({
      brokerageBasisRatio: input.brokerageBasisRatio,
      indBasis: input.indBasis,
      indAccounts,
      indKey,
      indBalance: input.indBalance,
      year: input.year,
    }),
    standardDeduction: taxRates.standardDeduction,
    discretionaryWithdrawalOrder: config.discretionaryWithdrawalOrder,
    taxMultiplier: taxRates.taxMultiplier,
  };
  const rothOwners = indAccounts.map((ia) => ({
    indKey: indKey(ia),
    ownerBirth: ia.ownerBirth,
  }));
  return { input, bracket, beside, rothOwners };
}

/** Cost (tax + penalty) of withdrawing exactly `trialWithdrawal`, through the real year's
 *  pipeline (the RMD first → … → computeTaxFromSlots); routing only reads the balances. */
function evaluateCost(
  trialWithdrawal: number,
  laggedTaxableSS: number,
  solverYear: SolverYear,
) {
  const { input, beside, bracket } = solverYear;
  const { taxRates, balances, eligibility, indAccounts, indKey } = input;
  const { year, filingStatus } = input;
  const routeResult = routeRmdFirst(
    input.rmdFloor,
    trialWithdrawal,
    input.config,
    input.accountBalance,
    { ...bracket, taxableSS: beside + laggedTaxableSS },
    eligibility,
    input.nonRetirement,
  );
  const clonedIndBalance = new Map(input.indBalance);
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
    indBasis: new Map(input.indBasis),
    preWithdrawalBalance: input.indBalance,
    withdrawals: decumulationIndWithdrawal,
  });
  const rothTaxableGrowth = splitRothWithdrawalForTax({
    accounts: solverYear.rothOwners,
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
    // What routing couldn't deliver (caps, exclusion, an empty pool): the search
    // grosses up what is delivered and stops once a larger trial delivers no more.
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

/** `evaluateCost` with routing's bracket caps reading W's own taxable SS, which itself
 *  depends on the Traditional draw. Iterates on the average of routed and priced shares
 *  (plain substitution oscillates: slope near -1). */
export function evaluateAtOwnSS(
  W: number,
  seedSS: number,
  solverYear: SolverYear,
) {
  let e = evaluateCost(W, seedSS, solverYear);
  for (
    let round = 0;
    round < SS_ROUTING_ROUNDS &&
    Math.abs(e.taxableSS - e.routedWithSS) > SS_ROUTING_TOLERANCE;
    round++
  )
    e = evaluateCost(W, (e.taxableSS + e.routedWithSS) / 2, solverYear);
  return e;
}
