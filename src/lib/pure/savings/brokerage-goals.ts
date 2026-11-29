// Brokerage Goals Calculator: enriches contribution engine output with goal funding status, a
// year-by-year brokerage projection and tax breakdowns. The engine tracks balances and goal
// withdrawals; this adds the goal-oriented view.

import { roundToCents, sumBy } from "@/lib/utils/math";
import {
  isOverflowTarget,
  isRetirementMoney,
  tracksCostBasis,
} from "@/lib/config/account-types";
import type {
  BrokerageDraw,
  EngineAccumulationYear,
  EngineYearProjection,
} from "../engine/types";

// --- Input ---

export type BrokerageGoalInput = {
  id: number;
  name: string;
  targetAmount: number;
  targetYear: number;
  priority: number;
};

type BrokerageGoalsInput = {
  asOfDate: Date;
  goals: BrokerageGoalInput[];
  /** Engine projection years (accumulation + decumulation). */
  engineYears: EngineYearProjection[];
};

// --- Output ---

type BrokerageGoalWithdrawal = {
  goalId: number;
  name: string;
  amount: number;
  basisPortion: number;
  gainsPortion: number;
  taxCost: number;
};

/** A planned withdrawal's draw, named by its label. */
type BrokeragePlannedWithdrawal = Omit<BrokerageGoalWithdrawal, "goalId">;

type BrokerageIndividualAccount = {
  name: string;
  category: string;
  balance: number;
  contribution: number;
  employerMatch: number;
  growth: number;
  intentionalContribution?: number;
  overflowContribution?: number;
};

export type BrokerageGoalYear = {
  year: number;
  /** The year's saving into the brokerage: the intentional contributions
   *  (employee + match) and the annual increase. */
  contribution: number;
  /** Employer match total (subset of contribution, shown separately in tooltips). */
  employerMatch: number;
  /** IRS limit overflow routed to brokerage by the engine. */
  overflow: number;
  /** A working year's annual increase (the ramp), within `contribution`. */
  ramp: number;
  /** Investment growth: the Portfolio parts' growth this year. */
  growth: number;
  /** Goal withdrawals processed by the engine this year. */
  goalWithdrawals: BrokerageGoalWithdrawal[];
  /** Planned withdrawals drawn this year, before the goals. */
  plannedWithdrawals: BrokeragePlannedWithdrawal[];
  /** Planned and goal withdrawals together, and their tax. */
  totalWithdrawal: number;
  totalTaxCost: number;
  endBalance: number;
  /** Cost basis: what was paid, above `endBalance` after a loss. */
  endBasis: number;
  /** `endBalance - endBasis`; negative when the brokerage sits below cost. */
  unrealizedGain: number;
  /** Pro-rate fraction for first year (e.g. 0.833 = 10/12 months). null for full years. */
  proRateFraction: number | null;
  /** Return rate applied this year. */
  returnRate: number;
  /** Per-account breakdown for Portfolio-filtered accounts. */
  individualAccounts: BrokerageIndividualAccount[];
};

export type BrokerageGoalStatus = {
  id: number;
  name: string;
  targetAmount: number;
  targetYear: number;
  /** Whether the engine fully funded this withdrawal. */
  funded: boolean;
  /** Brokerage balance at target year (after growth, before this withdrawal). */
  projectedBalance: number;
  /** Actual amount withdrawn (may be less than target if underfunded). */
  actualWithdrawal: number;
  /** Shortfall: targetAmount - actualWithdrawal (0 if fully funded). */
  shortfall: number;
  /** Tax cost on the withdrawal (capital gains on gains portion). */
  taxCost: number;
};

type BrokerageGoalsResult = {
  projectionByYear: BrokerageGoalYear[];
  goals: BrokerageGoalStatus[];
  warnings: string[];
};

// --- Calculator ---

/** A working year's draws as the page lists them: each goal's, and each
 *  planned withdrawal's under its label. */
function yearDraws(y: EngineAccumulationYear) {
  const view = (d: BrokerageDraw) => ({
    amount: d.amount,
    basisPortion: d.basisPortion,
    gainsPortion: d.gainsPortion,
    taxCost: d.taxCost,
  });
  return {
    goalWithdrawals: y.brokerageGoalWithdrawals.map((gw) => ({
      goalId: gw.goalId,
      name: gw.name,
      ...view(gw),
    })),
    plannedWithdrawals: (y.brokerageWithdrawals ?? []).map((w) => ({
      name: w.label ?? "Planned withdrawal",
      ...view(w),
    })),
  };
}

/** The Brokerage view counts Portfolio money only, the money goals draw:
 *  the year's slices outside Retirement, with or without accounts entered. */
const portfolioOf = (yearRow: EngineYearProjection) =>
  yearRow.sliceTotals.filter(
    (slice) => !isRetirementMoney(slice.parentCategory),
  );

export function calculateBrokerageGoals(
  input: BrokerageGoalsInput,
): BrokerageGoalsResult {
  const { goals, engineYears } = input;
  const warnings: string[] = [];
  if (
    engineYears.length > 0 &&
    engineYears.every((yearRow) => portfolioOf(yearRow).length === 0)
  )
    warnings.push(
      "No Portfolio-category accounts found — brokerage goals will show as shortfalls",
    );

  // Build goal status map from engine's accumulation years
  const goalStatusMap = new Map<number, BrokerageGoalStatus>();
  for (const goal of goals) {
    goalStatusMap.set(goal.id, {
      id: goal.id,
      name: goal.name,
      targetAmount: goal.targetAmount,
      targetYear: goal.targetYear,
      funded: false,
      projectedBalance: 0,
      actualWithdrawal: 0,
      shortfall: goal.targetAmount,
      taxCost: 0,
    });
  }

  // Extract brokerage-focused view from engine years
  const projectionByYear: BrokerageGoalYear[] = [];

  for (const yearRow of engineYears) {
    const portfolio = portfolioOf(yearRow);
    const afterTax = roundToCents(sumBy(portfolio, (slice) => slice.balance));
    const afterTaxBasis = roundToCents(
      sumBy(
        portfolio.filter((slice) => tracksCostBasis(slice.category)),
        (slice) => slice.costBasis!,
      ),
    );

    const contribution = roundToCents(
      sumBy(
        portfolio,
        (slice) => slice.intentionalContribution ?? slice.contribution,
      ),
    );
    const employerMatch = roundToCents(
      sumBy(portfolio, (slice) => slice.employerMatch),
    );
    const growth = roundToCents(sumBy(portfolio, (slice) => slice.growth));
    let overflow = 0;
    let ramp = 0;
    let goalWithdrawals: BrokerageGoalWithdrawal[] = [];
    let plannedWithdrawals: BrokeragePlannedWithdrawal[] = [];
    let totalWithdrawal = 0;
    let totalTaxCost = 0;
    let proRateFraction: number | null = null;

    if (yearRow.phase === "accumulation") {
      const accumulationYear = yearRow as EngineAccumulationYear;
      proRateFraction = accumulationYear.proRateFraction;

      overflow = roundToCents(
        sumBy(portfolio, (slice) => slice.overflowContribution ?? 0),
      );
      // A working year's overflow target slices state their ramp.
      ramp = roundToCents(
        sumBy(
          portfolio.filter((slice) => isOverflowTarget(slice.category)),
          (slice) => slice.rampContribution!,
        ),
      );

      ({ goalWithdrawals, plannedWithdrawals } = yearDraws(accumulationYear));
      const draws = [...plannedWithdrawals, ...goalWithdrawals];
      totalWithdrawal = roundToCents(sumBy(draws, (gw) => gw.amount));
      totalTaxCost = roundToCents(sumBy(draws, (gw) => gw.taxCost));

      // Update goal statuses
      for (const gw of accumulationYear.brokerageGoalWithdrawals) {
        const status = goalStatusMap.get(gw.goalId);
        if (!status) continue;
        status.projectedBalance = roundToCents(afterTax + gw.amount);
        status.actualWithdrawal = gw.amount;
        status.shortfall = roundToCents(
          Math.max(0, status.targetAmount - gw.amount),
        );
        status.funded = status.shortfall === 0;
        status.taxCost = gw.taxCost;
      }
    }

    // Build per-account breakdown for tooltips — Portfolio accounts only
    const filteredAccounts = yearRow.individualAccountBalances.filter(
      (ia) => !isRetirementMoney(ia.parentCategory),
    );

    projectionByYear.push({
      year: yearRow.year,
      contribution: roundToCents(contribution + ramp),
      employerMatch,
      overflow,
      ramp,
      growth,
      goalWithdrawals,
      plannedWithdrawals,
      totalWithdrawal,
      totalTaxCost,
      endBalance: roundToCents(afterTax),
      endBasis: roundToCents(afterTaxBasis),
      unrealizedGain: roundToCents(afterTax - afterTaxBasis),
      proRateFraction,
      returnRate: yearRow.returnRate,
      individualAccounts: filteredAccounts.map((ia) => ({
        name: ia.name,
        category: ia.category,
        balance: ia.balance,
        contribution: ia.contribution,
        employerMatch: ia.employerMatch,
        growth: ia.growth,
        intentionalContribution: ia.intentionalContribution,
        overflowContribution: ia.overflowContribution,
      })),
    });
  }

  // Check for goals with target years beyond projection range
  const lastYear =
    engineYears.length > 0 ? engineYears[engineYears.length - 1]!.year : 0;
  for (const goal of goals) {
    if (goal.targetYear > lastYear) {
      warnings.push(
        `Goal "${goal.name}" target year ${goal.targetYear} is beyond projection range`,
      );
    }
  }

  return {
    projectionByYear,
    goals: goals
      .map((g) => goalStatusMap.get(g.id))
      .filter((s): s is BrokerageGoalStatus => s != null),
    warnings,
  };
}
