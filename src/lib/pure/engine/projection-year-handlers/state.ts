/**
 * buildProjectionState — initializes mutable projection state.
 */
import { seedBrokerageBasis } from "../brokerage-basis";
import type { ProjectionInput } from "../types/projection-result";
import { isTaxFreeBucket } from "../../../config/account-types";
import { openingTotals } from "../../accounts/opening-totals";
import { initialCrossYearState } from "../spending-strategy";
import { buildSpecToAccountMapping } from "../individual-accounts/spec-accounts";
import { initRothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import type { RothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import type { ProjectionContext, ProjectionLoopState } from "./types";
import { yearEndTradByPart } from "./helpers";
import { startingSalary } from "./year-salary";
import type { YearIncome } from "@/lib/pure/tax/year-income";

/**
 * Initialize mutable projection state from input and context.
 */
export function buildProjectionState(
  input: ProjectionInput,
  ctx: ProjectionContext,
): ProjectionLoopState {
  // Mutable copy of accumulation defaults -- profile switches may update contributionRate
  const accumulationDefaults = { ...input.accumulationDefaults };

  // Clone contribution specs so salaryFraction updates don't mutate caller's input
  const contributionSpecs = input.contributionSpecs?.map((s) => ({ ...s }));

  // Active references for profile switching: pre-year-setup replaces them on
  // a switch but never mutates the objects, so no clone is needed unless a
  // handler writes into them.
  const activeEmployerMatchRateByCategory = input.employerMatchRateByCategory;
  const activeBaseYearContributions = input.baseYearContributions;
  const activeBaseYearEmployerMatch = input.baseYearEmployerMatch;
  const activeEmployerMatchByParentCat = input.employerMatchByParentCat;

  // Running balances: the per-category balances and the tax buckets the
  // opening parts hold (the one starting input).
  const { accountBalance, balances } = openingTotals(input.individualAccounts);

  // RMD tracking: prior year-end Traditional balance (used to compute RMD for current year)
  // Initialized from starting balances -- sum of all Traditional (pre-tax) across accounts.
  const priorYearEndTradBalance = balances.preTax;

  // Spending strategy cross-year state
  const spendingState = initialCrossYearState();

  // Each recorded year's whole tax year, for the next year's senior deduction
  const incomeHistory: YearIncome[] = [];

  // Individual account balances
  const indBalance = new Map<string, number>();
  for (const ia of ctx.indAccounts)
    indBalance.set(ctx.indKey(ia), ia.startingBalance);
  const priorYearEndTradByPart = yearEndTradByPart(ctx, indBalance);

  // Tracked Roth basis: one entry per taxFree-bucket account, seeded from
  // its rothBasisMeta snapshot; non-Roth accounts get no entry (not zero).
  const indBasis = new Map<string, RothBasisState>();
  const projectionStartYear = input.asOfDate.getFullYear();
  for (const ia of ctx.indAccounts) {
    if (!isTaxFreeBucket(ia.taxType)) continue;
    indBasis.set(
      ctx.indKey(ia),
      initRothBasisState(ia.rothBasisMeta ?? null, projectionStartYear),
    );
  }

  // Brokerage cost basis per account (each account's own starting basis).
  const brokBasis = seedBrokerageBasis(
    ctx.indAccounts,
    ctx.indKey,
    balances.afterTaxBasis,
  );

  const { specToAccount, accountsWithSpecs } = buildSpecToAccountMapping(
    contributionSpecs ?? [],
    ctx.indAccounts,
    ctx.indKey,
  );

  const starting = startingSalary(ctx);

  return {
    balances,
    accountBalance,
    priorYearEndTradBalance,
    priorYearEndTradByPart,
    projectedSalary: starting.salary,
    projectedExpenses: input.annualExpenses,
    budgetOnlyExpenses: input.annualExpenses,
    portfolioWithdrawal: null,
    projectedSalaryByPerson: starting.byPerson,
    indBalance,
    indBasis,
    brokBasis,
    specToAccount,
    accountsWithSpecs,
    contributionSpecs,
    activeEmployerMatchRateByCategory,
    activeBaseYearContributions,
    activeBaseYearEmployerMatch,
    activeEmployerMatchByParentCat,
    accumulationDefaults,
    spendingState,
    incomeHistory,
    irmaaTaxYears: new Map(),
    rmdNoOwnerWarned: false,
    decumulationExpensesSet: false,
    firstDecumulationYearStatedNeed: null,
    firstOverflowYear: null,
    firstOverflowAge: null,
    firstOverflowAmount: null,
    retirementDepletionYear: null,
    retirementDepletionAge: null,
    accountDepletions: [],
    depletionTracked: new Set<string>(),
    projectionByYear: [],
  };
}
