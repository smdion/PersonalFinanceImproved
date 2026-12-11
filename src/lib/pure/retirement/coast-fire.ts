/**
 * Coast FIRE: the earliest age contributions can stop and the plan still works — `assessPlan`
 * passes and the strategy's first-retirement-year spending covers the stated need (for
 * budget-continuation strategies that second test is X >= X, so the plan judge decides).
 */
import { planRetirementAge } from "@/lib/pure/household/household-timeline";
import { strategySpending } from "./strategy-spending";
import { assessPlan } from "./plan-outcome";
import { calculateProjection, firstSpendingYear, yearlyRate } from "../engine";
import type { AccountCategory } from "../../config/account-types";
import type {
  ProfileSwitch,
  ProjectionInput,
  ProjectionResult,
} from "../engine/types";
import { getAllCategories } from "../../config/account-types";
import { simulationSuccessRate } from "../simulation/success-rate";

/** The earliest age at which contributions can stop; none when unreachable. */
export type CoastFireAnswer =
  | { coastFireAge: number; status: "already_coast" | "found" }
  | { coastFireAge: null; status: "unreachable" };

export type CoastFireResult = CoastFireAnswer & {
  /** Retirement money at the end of the plan under the coast scenario. */
  endRetirementBalance: number;
  /** Sustainable annual withdrawal at retirement under the coast scenario. */
  sustainableWithdrawal: number;
  /** Projected expenses at the first decumulation year (nominal, inflated). */
  projectedExpensesAtRetirement: number;
  /** Those three in today's dollars: each divided by the engine's own price
   *  level in its year (the first retirement year; the last year run). */
  endRetirementBalanceToday: number;
  sustainableWithdrawalToday: number;
  projectedExpensesAtRetirementToday: number;
  /** At or past retirement age: nothing is left to stop, so "unreachable"
   *  means the plan itself fails. */
  retired: boolean;
};

/** Dollars of rounding slack when the first year's spending meets the stated need. */
const NET_WITHDRAWAL_ROUNDING_TOLERANCE = 1;

const UNREACHABLE: CoastFireResult = {
  coastFireAge: null,
  status: "unreachable",
  endRetirementBalance: 0,
  sustainableWithdrawal: 0,
  projectedExpensesAtRetirement: 0,
  endRetirementBalanceToday: 0,
  sustainableWithdrawalToday: 0,
  projectedExpensesAtRetirementToday: 0,
  retired: false,
};

function resultFrom(
  input: ProjectionInput,
  answer: CoastFireAnswer,
  projection: ProjectionResult,
  retired: boolean,
): CoastFireResult {
  const retirementYear = firstSpendingYear(projection.projectionByYear);
  const finalYear =
    projection.projectionByYear[projection.projectionByYear.length - 1];
  // What the household spends a year — with Social Security on top of a
  // portfolio-sized withdrawal that's not the strategy's amount; a part year's as a rate a year.
  const expenses = retirementYear
    ? yearlyRate(
        strategySpending(retirementYear),
        retirementYear.proRateFraction,
      )
    : 0;
  const endBalance = finalYear?.retirementBalance ?? 0;
  // The row the sustainable withdrawal comes from (projection.ts): the first
  // spending year, else the retirement year's; none when it's past the run.
  const withdrawalYear =
    retirementYear ??
    projection.projectionByYear.find((y) => y.year === input.retirementYear);
  return {
    ...answer,
    endRetirementBalance: endBalance,
    sustainableWithdrawal: projection.sustainableWithdrawal,
    projectedExpensesAtRetirement: expenses,
    endRetirementBalanceToday: finalYear
      ? endBalance / finalYear.priceLevel
      : 0,
    sustainableWithdrawalToday: withdrawalYear
      ? projection.sustainableWithdrawal / withdrawalYear.priceLevel
      : 0,
    projectedExpensesAtRetirementToday: retirementYear
      ? expenses / retirementYear.priceLevel
      : 0,
    retired,
  };
}

/** Returns true iff the projection funds expenses through end of plan
 *  (assessPlan) AND the strategy's first-year spending meets the
 *  household's stated need — Coast FIRE's own check on top of survival. */
function passes(projection: ProjectionResult): boolean {
  // Survival: the one plan judge (retirement money lasts, every year's
  // spending funded — penalty-locked and Portfolio-only money included).
  if (!assessPlan(projection).succeeded) return false;
  return meetsFirstYearNeed(projection);
}

/** Coast FIRE's own test on top of survival: the strategy's first
 *  retirement year spends at least the household's stated need. */
export function meetsFirstYearNeed(projection: ProjectionResult): boolean {
  const retirementYear = firstSpendingYear(projection.projectionByYear);
  // Set in the first retirement year from the Retirement budget; null only
  // when the plan never retires.
  const need = projection.firstDecumulationYearStatedNeed;
  if (!retirementYear || need == null) return false;
  // Against the stated need, never `sustainableWithdrawal`.
  return (
    strategySpending(retirementYear) >= need - NET_WITHDRAWAL_ROUNDING_TOLERANCE
  );
}

/** The Simulation's Coast FIRE verdict for one probe: enough trials pass
 *  the plan judge and, as at fixed returns, the run's deterministic year 1
 *  covers the stated need. */
export function simulatedCoastFirePasses(
  run: { successRate: number; deterministicProjection: ProjectionResult },
  threshold: number,
): boolean {
  return (
    reachesBar(run.successRate, threshold) &&
    meetsFirstYearNeed(run.deterministicProjection)
  );
}

const reachesBar = (successRate: number, threshold: number) =>
  successRate >= threshold;

/** The most trials a probe of `numTrials` can fail with its success rate still reaching
 *  `threshold`, judged on the run's own rate; -1 when no run can pass. */
export function simulatedCoastFireMaxFailures(
  numTrials: number,
  threshold: number,
): number {
  const passes = (failures: number) =>
    reachesBar(
      simulationSuccessRate(numTrials - failures, numTrials),
      threshold,
    );
  let failures = Math.max(-1, Math.floor(numTrials * (1 - threshold)));
  while (failures < numTrials && passes(failures + 1)) failures += 1;
  while (failures >= 0 && !passes(failures)) failures -= 1;
  return failures;
}

/** A retiree's answer: nothing is left to stop, so "already" when the plan passes. */
export function retiredCoastFireAnswer(
  planPasses: boolean,
  currentAge: number,
): CoastFireAnswer {
  return planPasses
    ? { coastFireAge: currentAge, status: "already_coast" }
    : { coastFireAge: null, status: "unreachable" };
}

/**
 * Earliest age contributions can stop and the plan still funds expenses through end of plan:
 * binary search over [currentAge, retirementAge), one engine run per probe.
 */
export function findCoastFireAge(input: ProjectionInput): CoastFireResult {
  const { currentAge } = input;
  const retirementAge = planRetirementAge(input);

  // Already retired: nothing left to stop, so "already" only when the plan
  // itself passes; otherwise it isn't reachable.
  if (currentAge >= retirementAge) {
    const projection = calculateProjection(input);
    return resultFrom(
      input,
      retiredCoastFireAnswer(passes(projection), currentAge),
      projection,
      true,
    );
  }

  // Helper: run the projection with contributions and employer match
  // zeroed from coastAge onward — the same mechanism as every router probe.
  const probeAt = (coastAge: number): ProjectionResult =>
    calculateProjection({
      ...input,
      profileSwitches: buildCoastFireProfileSwitches(input, coastAge),
    });

  // If stopping today passes, user is already Coast FIRE.
  const stopNow = probeAt(currentAge);
  if (passes(stopNow)) {
    return resultFrom(
      input,
      { coastFireAge: currentAge, status: "already_coast" },
      stopNow,
      false,
    );
  }

  // If stopping the year before retirement doesn't pass, unreachable.
  const maxCoastAge = retirementAge - 1;
  const stopLate = probeAt(maxCoastAge);
  if (!passes(stopLate)) {
    return UNREACHABLE;
  }

  // Binary search for earliest passing age in [currentAge + 1, maxCoastAge].
  let lo = currentAge + 1;
  let hi = maxCoastAge;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (passes(probeAt(mid))) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }

  return resultFrom(
    input,
    { coastFireAge: lo, status: "found" },
    probeAt(lo),
    false,
  );
}

/**
 * `profileSwitches` plus a synthetic switch at the coast year zeroing contributions, employer
 * match and contribution rate (sticky forward; later user switches dropped). Every Coast FIRE
 * probe uses this: `contributionRate: 0` alone keeps Portfolio savings and flat employer money.
 */
export function buildCoastFireProfileSwitches(
  baseEngineInput: Pick<
    ProjectionInput,
    "asOfDate" | "currentAge" | "profileSwitches"
  >,
  coastAge: number,
): ProfileSwitch[] {
  const coastYear =
    baseEngineInput.asOfDate.getFullYear() +
    (coastAge - baseEngineInput.currentAge);
  const zeroRecord = Object.fromEntries(
    getAllCategories().map((c) => [c, 0]),
  ) as Record<AccountCategory, number>;
  const coastSwitch: ProfileSwitch = {
    year: coastYear,
    contributionSpecs: [],
    employerMatchRateByCategory: zeroRecord,
    baseYearContributions: zeroRecord,
    baseYearEmployerMatch: zeroRecord,
    contributionRate: 0,
  };
  const userSwitches = baseEngineInput.profileSwitches ?? [];
  return [...userSwitches.filter((s) => s.year < coastYear), coastSwitch];
}
