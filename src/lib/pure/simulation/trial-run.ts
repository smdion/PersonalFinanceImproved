/** The Simulation's trials: each one's draws, its engine run and what it records. */
import { planEndAge } from "@/lib/pure/household/household-timeline";
import { assessPlan, type PlanFailureReason } from "../retirement/plan-outcome";
import { calculateProjection } from "../engine";
import {
  runPhases,
  stabilityReading,
  strategyBaselines,
  yearRatio,
} from "./stability-reading";
import { runInflationPath } from "../engine/inflation-path";
import { strategyAnchorRate } from "@/lib/pure/retirement/gk-anchor-rate";
import { createPRNG, sampleBlendedReturn, sampleNormalMeanStd } from "./random";
import type { TrialRange, TrialSetup } from "./monte-carlo.types";
import type { ProjectionInput } from "../engine/types";
import { roundToCents, safeDivide } from "../../utils/math";
import { SIMULATION_SPENDING_STABILITY_THRESHOLD } from "../../constants";

/** The trials' records: each one's balances, verdict and spending, by year. */
export type TrialRecords = ReturnType<typeof runTrials>;

export function runTrials(
  setup: TrialSetup,
  onProgress: ((done: number, total: number) => void) | undefined,
  { from, to }: TrialRange = { from: 0, to: setup.numTrials },
) {
  const { engineInput, inflationRisk, strategyUsesRaise } = setup;
  // Compute deterministic projection first (always returned for comparison)
  const deterministicProjection = calculateProjection(engineInput);

  const startAge = engineInput.currentAge;
  const endAge = planEndAge(engineInput);
  const numYears = endAge - startAge + 1;
  const perYear = (length = numYears): number[][] =>
    Array.from({ length }, () => []);

  // Storage for per-year balances across trials (year index → array of end
  // balances), nominal and in today's dollars — each trial deflated by its
  // own inflation before sorting, never the percentiles afterwards.
  const balancesByYear = perYear();
  const balancesTodayByYear = perYear();

  // Per spending year, the trials' spending ratios: index 0 is the first that spends.
  const phases = runPhases(
    deterministicProjection.projectionByYear,
    engineInput,
  );
  const numDecumulationYears = phases.spending.length;
  const stratRatiosByDecumulationYear = perYear(numDecumulationYears);
  const budgetRatiosByDecumulationYear = perYear(numDecumulationYears);

  // Per-trial outcome tracking
  const terminalBalances: number[] = [];
  const terminalBalancesToday: number[] = [];
  // Trials that failed on a penalty gap (money there but locked behind
  // early-withdrawal penalties), and every trial's verdict. Parallel arrays
  // to terminalBalances, indexed by trial.
  const hadPenaltyAvoidedShortfall: boolean[] = [];
  const trialSucceeded: boolean[] = [];
  // Per trial, the decumulation years' penaltyAvoidedShortfall summed in today's dollars (by
  // pvDeflator): how much the 55->59½ gap leaves short. 0 unless the boolean above is true.
  const penaltyAvoidedShortfallAmountsPV: number[] = [];
  const failureAges: number[] = [];
  const failureReasonCounts: Record<PlanFailureReason, number> = {
    depleted: 0,
    penaltyGap: 0,
    shortfall: 0,
  };
  const sustainableWithdrawals: number[] = [];
  const sustainableWithdrawalsPV: number[] = [];
  let spendingStableCount = 0;
  let budgetStableCount = 0;

  // Each trial's draws and price level by year, for the assumptions on the bands.
  const strategy = engineInput.decumulationDefaults.withdrawalStrategy;
  const gkAnchorRates: number[] = [];
  const returnsByYear = perYear();
  const inflationRatesByYear = perYear();
  const raisesByYear = perYear();
  const priceLevelsByYear = perYear();

  // The household's own rates — each trial's inflation varies around them.
  const baseInflation = engineInput.inflationRate;

  // Report progress every ~2% of the range's trials so the callback overhead stays negligible
  // while a caller can still show "N/total".
  const progressInterval = Math.max(1, Math.floor((to - from) / 50));

  // Trials from..to-1 (all by default); each draws from its own seed, the run's plus its index.
  for (let trial = from; trial < to; trial++) {
    const done = trial - from;
    if (onProgress && (done % progressInterval === 0 || trial === to - 1)) {
      onProgress(done, to - from);
    }
    const rng = createPRNG(setup.seed + trial);

    // Generate randomized return rates for this trial
    const trialReturnRates: { label: string; rate: number }[] = [];
    for (let yearIndex = 0; yearIndex < numYears; yearIndex++) {
      const age = startAge + yearIndex;
      // Correlated log-normal draws, centered on the asset class means and
      // blended by this age's glide path.
      let annualReturn = sampleBlendedReturn(
        rng,
        setup.assetClasses,
        setup.choleskyL,
        setup.glidePath,
        age,
      );

      // Clamp extreme returns (prevent unrealistic scenarios)
      annualReturn = Math.max(annualReturn, setup.clampMin);
      annualReturn = Math.min(annualReturn, setup.clampMax);

      trialReturnRates.push({ label: `Age ${age}`, rate: annualReturn });
      returnsByYear[yearIndex]!.push(annualReturn);
    }

    // Optional inflation risk: one shock per year around the household's inflation (the engine
    // reads the same path; here only its price levels). No spread = the plan's exact rates.
    const inflationShocks =
      inflationRisk && inflationRisk.stdDev > 0
        ? Array.from({ length: numYears }, () =>
            sampleNormalMeanStd(rng, 0, inflationRisk.stdDev),
          )
        : undefined;
    const trialInflation = runInflationPath(
      { asOfDate: engineInput.asOfDate, inflationShocks },
      {
        inflationRate: baseInflation,
        postRetirementRaise: engineInput.postRetirementRaise,
      },
    );
    // Today's dollars: deflated by the inflation this trial ran with (the general
    // rate each year), so a hot trial reads poorer than a cool one, same balance.
    const todayDeflator = (yearIndex: number) =>
      trialInflation.growth(yearIndex);
    if (inflationShocks)
      for (let yearIndex = 0; yearIndex < numYears; yearIndex++) {
        priceLevelsByYear[yearIndex]!.push(todayDeflator(yearIndex));
        inflationRatesByYear[yearIndex]!.push(trialInflation.rate(yearIndex));
        if (strategyUsesRaise && yearIndex >= phases.firstRetiredIndex)
          raisesByYear[yearIndex]!.push(trialInflation.postRate(yearIndex));
      }
    const pvDeflator = todayDeflator(phases.sustainableIndex);

    // Build modified engine input for this trial.
    const trialInput: ProjectionInput = {
      ...engineInput,
      returnRates: trialReturnRates,
      inflationShocks,
    };

    const result = calculateProjection(trialInput);

    // Collect per-year end balances.
    // Retirement money (A6): Portfolio balances never fund retirement, so
    // the bands, median and terminal balances leave them out.
    for (
      let yearIndex = 0;
      yearIndex < numYears && yearIndex < result.projectionByYear.length;
      yearIndex++
    ) {
      const balance = result.projectionByYear[yearIndex]!.retirementBalance;
      balancesByYear[yearIndex]!.push(roundToCents(balance));
      balancesTodayByYear[yearIndex]!.push(
        roundToCents(balance / todayDeflator(yearIndex)),
      );
    }

    // Terminal balance
    const lastIndex = result.projectionByYear.length - 1;
    const lastYear = result.projectionByYear[lastIndex];
    terminalBalances.push(roundToCents(lastYear?.retirementBalance ?? 0));
    terminalBalancesToday.push(
      roundToCents(
        (lastYear?.retirementBalance ?? 0) / todayDeflator(lastIndex),
      ),
    );

    // One judge (plan-outcome.ts): fails when retirement money runs out or a year's spending
    // goes unmet, never kept alive by an unspendable balance. Penalty gaps are tallied too.
    const outcome = assessPlan(result);
    trialSucceeded.push(outcome.succeeded);
    hadPenaltyAvoidedShortfall.push(outcome.failureReason === "penaltyGap");
    // Each year's shortfall in today's dollars by its own year — summing
    // nominal years and dividing once by the retirement-year deflator gave
    // retirement-year dollars.
    penaltyAvoidedShortfallAmountsPV.push(
      result.projectionByYear.reduce(
        (sum, y, i) =>
          y.phase === "decumulation"
            ? sum + (y.penaltyAvoidedShortfall ?? 0) / todayDeflator(i)
            : sum,
        0,
      ),
    );

    // Failure age and reason (the plan judge's, not depletion alone).
    if (!outcome.succeeded) {
      failureAges.push(outcome.failureAge);
      failureReasonCounts[outcome.failureReason]++;
    }

    // Spending stability: withdrawals ≥ the threshold share of baseline every year that spends,
    // each a rate a year (stabilityReading and strategyBaselines, shared with the chart), the
    // anchor's draw kept up with the inflation this trial saw.
    const anchor = strategyAnchorRate(strategy, result.projectionByYear);
    if (anchor !== null) gkAnchorRates.push(anchor);
    const readings = stabilityReading(result.projectionByYear);
    if (readings.length > 0) {
      const asOf = engineInput.asOfDate.getFullYear();
      const grown = (from: number, to: number) =>
        trialInflation.growthBetween(from - asOf, to - asOf);
      const baselines = strategyBaselines(readings, strategyUsesRaise, grown);
      // Each year's ratio (yearRatio) feeds both the trial's verdict and the chart's bands.
      // Budget: strategySpending against the year's real budget (budgetOnlyExpenses, never
      // changed by a strategy's guardrails), so a budget year has no unmet-need reading.
      const stratRatios = readings.map((entry, i) => {
        const unmet = entry.row.unmetNeedMaterial === true;
        return yearRatio(entry.draw, baselines[i]!, unmet);
      });
      const budgetRatios = readings.map((entry) =>
        yearRatio(entry.spending, entry.budget, false),
      );
      const holds = (r: number) => r >= SIMULATION_SPENDING_STABILITY_THRESHOLD;
      if (stratRatios.every(holds)) spendingStableCount++;
      if (budgetRatios.every(holds)) budgetStableCount++;
      stratRatios.slice(0, numDecumulationYears).forEach((ratio, di) => {
        stratRatiosByDecumulationYear[di]!.push(ratio);
        budgetRatiosByDecumulationYear[di]!.push(budgetRatios[di]!);
      });
    } else {
      spendingStableCount++; // no decumulation = vacuously stable
      budgetStableCount++;
    }

    // Sustainable withdrawal (nominal and present value)
    sustainableWithdrawals.push(result.sustainableWithdrawal);
    sustainableWithdrawalsPV.push(
      safeDivide(result.sustainableWithdrawal, pvDeflator, 0),
    );
  }
  onProgress?.(to - from, to - from);

  return {
    deterministicProjection,
    startAge,
    numYears,
    balancesByYear,
    balancesTodayByYear,
    numDecumulationYears,
    stratRatiosByDecumulationYear,
    budgetRatiosByDecumulationYear,
    terminalBalances,
    terminalBalancesToday,
    hadPenaltyAvoidedShortfall,
    trialSucceeded,
    penaltyAvoidedShortfallAmountsPV,
    failureAges,
    failureReasonCounts,
    sustainableWithdrawals,
    sustainableWithdrawalsPV,
    spendingStableCount,
    budgetStableCount,
    gkAnchorRates,
    returnsByYear,
    inflationRatesByYear,
    raisesByYear,
    priceLevelsByYear,
    ...phases,
  };
}
