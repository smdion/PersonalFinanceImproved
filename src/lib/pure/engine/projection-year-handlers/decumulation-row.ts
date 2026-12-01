/** The decumulation year's row: what its stages settled, as the response reports it. */
import { roundToCents, sumBy } from "../../../utils/math";
import {
  getAllCategories,
  nonMedicalPenaltyRate,
} from "../../../config/account-types";
import { cloneAccountBalances } from "../balance-utils";
import type { EngineDecumulationYear } from "../types/projection-result";
import type { rmdIncomeByOwner } from "./decumulation-income";
import type { qcdStep } from "./rmd-step";
import type { settleYearDraws } from "./tax-year-settlement";
import type { fundingShortfallForYear } from "./funding-shortfall";
import type { yearCliffChecks } from "./year-cliffs";
import type { closeDecumulationYear } from "./year-end";
import type { RepricedFlow } from "./conversion-year-reprice";
import { shareOfYearReturn } from "./stated-need";
import type { decumulationPortfolioContributions } from "./portfolio-contributions";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The stages' results the row reads beyond the flow, by stage. */
export type DecumulationRowParts = {
  owed: ReturnType<typeof rmdIncomeByOwner>;
  qcd: ReturnType<typeof qcdStep>;
  settle: ReturnType<typeof settleYearDraws>;
  shortfall: ReturnType<typeof fundingShortfallForYear>;
  cliffs: ReturnType<typeof yearCliffChecks>;
  closed: ReturnType<typeof closeDecumulationYear>;
};

/** The year's row, its fields in the response's order. */
export function decumulationYearRow(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: RepricedFlow & {
    contributions: ReturnType<typeof decumulationPortfolioContributions>;
  },
  parts: DecumulationRowParts,
): EngineDecumulationYear {
  const { balances, accountBalance } = state;
  const { year, age, config, eligibility, ssIncome, ssIncomeByPerson } =
    thisYear;
  const { estTraditionalPortion, priorYearEndTradBalance } = thisYear;
  const { returnRate, strategyAction, spendingShare } = thisYear.setup;
  const { grownStandardDeduction } = thisYear.tables;
  const { afterTaxNeed, targetWithdrawal, pay } = flow.need;
  const { preWithdrawalAcctBal, routeResult, slots, routeWarnings } =
    flow.route;
  const { totalWithdrawal, totalRothWithdrawal, totalTraditionalWithdrawal } =
    flow.rmd;
  const { rmdDivisor, ownerRmd, rmdOverrodeRouting } = flow.rmd;
  const { rmdShortfallAmount, rmdAmount } = flow.rmd;
  const { taxableSS } = flow.priced;
  const { penaltyCost, ssTaxCost, grossUpFactor } = flow.parts;
  const { rothConversionAmount, rothConversionTaxCost } = flow.conversion;
  const { rmdSmoothingShortfall, rothConversionIrmaaCapped } = flow.conversion;
  const { taxCost, postConversionLtcgRate, niitAmount } = flow.repriced;
  const { rmdByPerson } = parts.owed;
  const { totalQcd, qcdByPerson } = parts.qcd;
  const { rmdExcessAmount } = parts.settle;
  const { deliveredAfterTax, shortfallMaterialityFloor } = parts.shortfall;
  const { unmetNeedRaw, unmetNeedMaterial } = parts.shortfall;
  const { penaltyAvoidedShortfall, nonRetirementShortfall } = parts.shortfall;
  const { paid, reinvested } = parts.shortfall.irmaaPayment;
  const { irmaa, acaStatus, acaMagiHeadroom } = parts.cliffs;
  const { yearEnd } = parts.closed;

  return {
    year,
    age,
    priceLevel: ctx.inflation.growth(year - ctx.input.asOfDate.getFullYear()),
    phase: "decumulation",
    proRateFraction: spendingShare < 1 ? spendingShare : null,
    projectedExpenses: roundToCents(state.projectedExpenses * spendingShare),
    spending: roundToCents(deliveredAfterTax - paid - reinvested + ssIncome),
    withdrawalSized: state.portfolioWithdrawal !== null,
    budgetOnlyExpenses: roundToCents(state.budgetOnlyExpenses * spendingShare),
    hasBudgetOverride: ctx.budgetOverrideMap.has(year),
    brokerageContribution: flow.contributions.decumBrokerageContribution,
    brokerageRampContribution: flow.contributions.decumRampAmount,
    targetWithdrawal,
    config,
    slots,
    totalWithdrawal,
    totalRothWithdrawal,
    totalTraditionalWithdrawal,
    taxCost,
    // On the withdrawal: Social Security's tax is owed with or without a draw (`ssTaxCost`, own line).
    effectiveTaxRate:
      totalWithdrawal > 0 ? (taxCost - ssTaxCost) / totalWithdrawal : 0,
    ssTaxCost,
    ssIncome,
    ssIncomeByPerson,
    ...(pay.gross > 0 ? { workPay: pay.gross } : {}),
    afterTaxNeed,
    grossUpFactor,
    estTraditionalPortion,
    bracketTraditionalCap: routeResult.traditionalCap,
    standardDeduction: grownStandardDeduction,
    discretionaryTierBreakdown: routeResult.tierBreakdown,
    rothBasisCapacity: routeResult.rothBasisCapacity,
    brokerageZeroLtcgCapacity: routeResult.brokerageZeroLtcgCapacity,
    unmetNeed: unmetNeedRaw,
    unmetNeedMaterial,
    shortfallMaterialityFloor,
    penaltyAvoidedShortfall,
    nonRetirementShortfall,
    penaltyCost,
    deliveredAfterTax,
    penaltyLockedStillExcluded: eligibility
      ? roundToCents(
          sumBy(
            getAllCategories().filter((c) => nonMedicalPenaltyRate(c) == null),
            (c) => eligibility.penaltyExposedTotalStillExcluded[c],
          ),
        )
      : undefined,
    preWithdrawalAcctBal,
    retirementBalance: yearEnd.retirementBalance,
    allAccountsBalance: yearEnd.allAccountsBalance,
    balanceByTaxType: { ...balances },
    balanceByAccount: cloneAccountBalances(accountBalance),
    ...parts.closed.accountView,
    // The return the year grew by (a part year's share of it), and its rate a year.
    returnRate: shareOfYearReturn(returnRate, thisYear.setup.planShare),
    annualizedReturnRate: returnRate,
    rmdAmount,
    rmdByPerson,
    rmdDivisor,
    priorYearEndTradBalance,
    rmdOverrodeRouting,
    rmdShortfallAmount,
    ...(ownerRmd && ownerRmd.rmdReassignedAmount > 0
      ? { rmdReassignedAmount: ownerRmd.rmdReassignedAmount }
      : {}),
    rmdExcessAmount,
    rmdSmoothingShortfall,
    qcdAmount: totalQcd,
    qcdByPerson: qcdByPerson.length > 0 ? qcdByPerson : undefined,
    taxableSS,
    ltcgRate: postConversionLtcgRate,
    rothConversionAmount,
    rothConversionTaxCost,
    rothConversionIrmaaCapped,
    strategyAction,
    niitAmount,
    irmaaCost: irmaa.cost,
    ...(irmaa.onTop > 0 ? { irmaaPaid: irmaa.onTop } : {}),
    acaStatus,
    acaSubsidyPreserved: acaStatus === "kept",
    acaMagiHeadroom,
    warnings: routeWarnings,
  };
}
