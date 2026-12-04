/** The decumulation year's tax, priced from its draws (`priceYearTax`), then settled. */
import { roundToCents } from "../../../utils/math";
import { ageInYear } from "../../../utils/date";
import { isOverflowTarget } from "../../../config/account-types";
import { soleBeneficiarySpouseAges } from "../../../config/rmd-tables";
import { followInflows, shareSale } from "../brokerage-basis";
import { reinvestRmdExcess, trackDepletions } from "../balance-deduction";
import { floorParts } from "../category-slices";
import { performRothConversion } from "../roth-conversion";
import { conversionRate } from "../conversion-room";
import { rmdOwnerOf } from "../rmd-enforcement";
import { computeRmdSmoothingTargets } from "../rmd-smoothing";
import { yearlyRate } from "../yearly-rate";
import { surplusCreditFor } from "../draw-cost";
import { applyLumpSums } from "./lump-sum";
import { isRetirementTraditional, perOwnerRmds } from "./helpers";
import { irmaaOutsideNeed } from "./irmaa-charge";
import { irmaaCapTerms } from "./whole-tax-year";
import type { ConversionTaxTerms } from "../conversion-tax";
import { refreshViews } from "./settle";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import type { yearNeed } from "./year-need";
import type { priceYearTax, takeYearDraw } from "./draw-flow";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** What a decumulation year's stages have settled so far, by stage (the draw's route,
 *  RMD and accounts, `takeYearDraw`); each later stage takes the ones it reads (`Pick`). */
export type DecumulationFlow = ReturnType<typeof takeYearDraw> & {
  need: ReturnType<typeof yearNeed>;
  priced: ReturnType<typeof priceYearTax>;
  parts: ReturnType<typeof pricedYearParts>;
  conversion: ReturnType<typeof yearRothConversion>;
};

/** The priced year's parts the settlement reads (the brokerage slot's basis
 *  and gains, penalty and SS tax, the surplus credit), and the post-RMD gross-up. */
export function pricedYearParts(
  state: ProjectionLoopState,
  flow: Pick<DecumulationFlow, "need" | "route" | "rmd" | "priced">,
) {
  const { balances } = state;
  const { taxFromSlots, cost } = flow.priced;
  const { slots } = flow.route;
  const { ssSurplus, taxEstimate, afterTaxNeed } = flow.need;
  const { rmdOverrodeRouting } = flow.rmd;
  const brokerageGainsPortion = taxFromSlots.brokerageGainsPortion;
  // This year's ordinary income, wages and non-qualified Roth growth included: the gains stack on it.
  const actualTaxableIncome = taxFromSlots.actualTaxableIncome;
  // The overflow-target slots drawn share the sale's basis and gains, under
  // computeTaxFromSlots's own gate (left undefined otherwise, never 0/0).
  if (taxFromSlots.brokerageWithdrawal > 0 && balances.afterTax > 0)
    shareSale(
      slots.filter((s) => isOverflowTarget(s.category) && s.withdrawal > 0),
      taxFromSlots.brokerageBasisPortion,
      brokerageGainsPortion,
    );

  const penaltyCost = taxFromSlots.penaltyCost;
  const { ssTaxCost } = cost;
  const surplusCredit = (tax: number) => surplusCreditFor(ssSurplus, tax);

  let { grossUpFactor } = taxEstimate;
  // grossUpFactor after the RMD (diagnostics): an RMD can add Traditional
  // tax the estimate didn't see. Penalty cost counts too (RMD dollars carry
  // none). Nothing is grossed up when the strategy fixed the withdrawal.
  if (
    rmdOverrodeRouting &&
    afterTaxNeed > 0 &&
    state.portfolioWithdrawal === null
  ) {
    const postRmdTotalCost = roundToCents(cost.incomeTax + penaltyCost);
    const postRmdEffRate = postRmdTotalCost / (afterTaxNeed + postRmdTotalCost);
    // Not safeDivide: the guard is `< 1`, and a rate above 1 (over-withheld)
    // is a distinct case from a zero denominator.
    grossUpFactor =
      postRmdEffRate < 1 ? 1 / (1 - postRmdEffRate) : grossUpFactor;
  }

  return {
    brokerageGainsPortion,
    actualTaxableIncome,
    penaltyCost,
    ssTaxCost,
    surplusCredit,
    grossUpFactor,
  };
}

/** The year's draws settled: landed on the accounts, lump sums in, the year's
 *  excess found and the RMD's part reinvested (at most what it added),
 *  the accounts floored, the categories refreshed, depletions tracked. */
export function settleYearDraws(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: Omit<DecumulationFlow, "conversion">,
) {
  const { indAccounts, indKey } = ctx;
  const { accountBalance, indBalance, brokBasis } = state;
  const { depletionTracked, accountDepletions } = state;
  const { config, year, age } = thisYear;
  const { afterTaxNeed, irmaa, ssSurplus } = flow.need;
  // Each account's draw (distributeYearDraws, on copies) lands.
  for (const [k, v] of flow.drawn.ledger.indBalance) state.indBalance.set(k, v);
  for (const [k, v] of flow.drawn.ledger.brokBasis) state.brokBasis.set(k, v);
  for (const [k, v] of flow.drawn.ledger.indBasis) state.indBasis.set(k, v);
  // Lump sums (one-time, outside limits) are cash in: new basis in the
  // brokerage account they land in.
  followInflows(indAccounts, indKey, indBalance, brokBasis, () =>
    applyLumpSums(config.lumpSums, ctx, state),
  );

  // What is left past the need, the year-start charge and the draw's whole
  // cost (tax, NIIT and penalty; the row's NIIT is charged in the re-price).
  const excess = reinvestRmdExcess(
    config.rmdExcessHandling,
    {
      // The RMD step's rmdAdded and totalWithdrawal.
      ...flow.rmd,
      afterTaxNeed: afterTaxNeed + irmaaOutsideNeed(irmaa, state),
      ssSurplus,
      cost: flow.priced.cost,
    },
    indAccounts,
    indBalance,
    indKey,
    brokBasis,
  );

  floorParts(ctx, state);
  // The categories from the parts before the depletions read them.
  refreshViews(ctx, state);

  // Track per-account depletions
  trackDepletions(
    accountBalance,
    depletionTracked,
    accountDepletions,
    year,
    age,
  );

  return excess;
}

/** RMD smoothing's target, then the Roth conversion of Retirement money as it
 *  stands after the year's lump sums, its tax paid from Retirement brokerage. */
export function yearRothConversion(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: Pick<DecumulationFlow, "need" | "route" | "rmd" | "priced" | "parts">,
  onTop: ConversionTaxTerms,
) {
  const { rmdStartAgeByPerson, indAccounts, indKey, input } = ctx;
  const { filingStatus } = input;
  const { indBalance, balances, brokBasis, accountBalance } = state;
  const { config, year, taxRates } = thisYear;
  const nonRetirement = computeNonRetirementExclusion(
    indAccounts,
    indBalance,
    indKey,
  );
  const { totalTraditionalWithdrawal } = flow.rmd;
  const { targetWithdrawal, pay } = flow.need;
  const { resolvedConversionTarget } = flow.route;
  const { taxableSS, taxFromSlots, standardDeduction } = flow.priced;
  const share = thisYear.setup.spendingShare; // none past mid-December in year 0
  // RMD-aware conversion smoothing (rmd-smoothing.ts): per owner, so tracked accounts only.
  let rmdSmoothingTarget: number | undefined;
  if (config.rmdSmoothingEnabled && perOwnerRmds(ctx) && share > 0) {
    const smoothingPeople = Array.from(rmdStartAgeByPerson.entries()).map(
      ([personId, { startAge, birthYear }]) => {
        const personTraditionalBalance = indAccounts
          .filter(
            (ia) =>
              rmdOwnerOf(ia, ctx.primaryPersonId) === personId &&
              isRetirementTraditional(ia),
          )
          .reduce(
            (s, ia) => s + Math.max(0, indBalance.get(indKey(ia)) ?? 0),
            0,
          );
        return {
          personId,
          currentAge: ageInYear(birthYear, year),
          rmdStartAge: startAge,
          personTraditionalBalance,
        };
      },
    );
    const smoothingResult = computeRmdSmoothingTargets({
      enabled: true,
      people: smoothingPeople,
      spouses: soleBeneficiarySpouseAges(
        filingStatus,
        rmdStartAgeByPerson,
        year,
      ),
      householdTraditionalBalance: balances.preTax,
      returnRateMap: ctx.returnRateMap,
      // Retirement money's Traditional share, never this year's draw mix.
      traditionalShare: thisYear.estTraditionalPortion,
      // A year's draw, not spending (Social Security covers part of spending), part year's ÷ share.
      currentProjectedAnnualSpendingNeed: yearlyRate(targetWithdrawal, share),
      postRetirementInflationRate: ctx.validatedPostRetirementInflation,
    });
    if (smoothingResult.householdSmoothingTarget > 0)
      rmdSmoothingTarget = smoothingResult.householdSmoothingTarget;
  }

  const converted = performRothConversion({
    enableRothConversions: taxRates.enableRothConversions,
    taxBrackets: thisYear.tables.grownTaxBrackets,
    taxMultiplier: taxRates.taxMultiplier,
    standardDeduction,
    rothConversionTarget: conversionRate(config, taxRates),
    // The fallback with no conversion rate: conversionRoutingInputs' resolved target
    // (engine-snapshot fixtures 31/41/54/55/61 pin its order).
    rothBracketTarget: resolvedConversionTarget,
    totalTraditionalWithdrawal: totalTraditionalWithdrawal + pay.portfolioRmd,
    socialSecurity: { gross: thisYear.ssIncome, taxable: taxableSS },
    wages: pay.wages,
    rothTaxableGrowth: taxFromSlots.rothTaxableGrowth,
    brokerageGainsPortion: flow.parts.brokerageGainsPortion,
    irmaa: irmaaCapTerms(ctx, thisYear, flow),
    filingStatus,
    balances,
    accountBalance,
    // Portfolio-parented money stays out of the conversion and its tax.
    nonRetirement,
    parts: {
      accounts: indAccounts,
      balances: indBalance,
      keyOf: indKey,
      basis: brokBasis,
      rothBasis: state.indBasis,
      year,
    },
    rmdSmoothingTarget,
    rmdSmoothingMaxBracketTarget: config.rmdSmoothingMaxBracketTarget,
    taxOnTop: onTop.tax,
  });
  return { ...converted, saleGainsOf: onTop.saleGainsOf };
}
