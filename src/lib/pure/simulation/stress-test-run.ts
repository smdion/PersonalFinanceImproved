/** The stress test: the projection re-run at the conservative, baseline and optimistic scenarios. */

import { planEndAge } from "@/lib/pure/household/household-timeline";
import { assessPlan } from "@/lib/pure/retirement/plan-outcome";
import {
  calculateProjection,
  retirementSpendingGrowth,
} from "@/lib/pure/engine";
import { getStressTestScenarios } from "./stress-test";
import { clampInflationRate } from "./inflation-rate";
import { roundToCents } from "@/lib/utils/math";

type ProjectionInput = Parameters<typeof calculateProjection>[0];

interface StressTestRunInput {
  // Engine input subset, as buildEnginePayload exposes it; spread into calculateProjection with
  // overrides below, so it's cast at the call boundary.
  baseEngineInput: Omit<
    ProjectionInput,
    "decumulationDefaults" | "accumulationOverrides" | "decumulationOverrides"
  >;
  /** The household's saved "Changes by year" (resolved by the caller); omitted = none. */
  accumulationOverrides?: ProjectionInput["accumulationOverrides"];
  decumulationOverrides?: ProjectionInput["decumulationOverrides"];
  /** Built by the caller via `buildDecumulationDefaults` (the household's real routing,
   *  RMD/QCD, order and strategy). Each scenario overrides only `withdrawalRate`; this file
   *  isn't a router, so it doesn't build it. */
  decumulationDefaults: ProjectionInput["decumulationDefaults"];
}

interface StressTestScenarioResult {
  label: string;
  description: string;
  returnRate: number;
  inflationRate: number;
  salaryGrowthRate: number;
  withdrawalRate: number;
  nestEggAtRetirement: number;
  sustainableWithdrawal: number;
  /** First age the plan falls short (assessPlan), null if it holds. */
  failureAge: number | null;
}

/** Runs the three scenarios against the plan, each overriding returnRates (flat at its nominal
 *  rate), inflationRate, salaryGrowthRate and withdrawalRate. */
export function runStressTestScenarios(
  input: StressTestRunInput,
): StressTestScenarioResult[] {
  const { baseEngineInput, decumulationDefaults } = input;
  const stressScenarios = getStressTestScenarios();

  return stressScenarios.map((scenario) => {
    const flatReturnRates: { label: string; rate: number }[] = [];
    for (
      let a = baseEngineInput.currentAge;
      a <= planEndAge(baseEngineInput);
      a++
    ) {
      flatReturnRates.push({ label: `Age ${a}`, rate: scenario.returnRate });
    }

    const scenarioDecumulationDefaults = {
      ...decumulationDefaults,
      withdrawalRate: scenario.withdrawalRate,
    };

    const result = calculateProjection({
      ...baseEngineInput,
      returnRates: flatReturnRates,
      inflationRate: scenario.inflationRate,
      // The household's gap between the two held rates stays, as in a Simulation.
      ...(baseEngineInput.postRetirementRaise != null
        ? {
            postRetirementRaise:
              scenario.inflationRate +
              retirementSpendingGrowth(baseEngineInput) -
              clampInflationRate(baseEngineInput.inflationRate),
          }
        : {}),
      salaryGrowthRate: scenario.salaryGrowthRate,
      salaryGrowthRateByPerson: undefined, // the scenario's rate, for everyone
      decumulationDefaults: scenarioDecumulationDefaults,
      // The household's saved "Changes by year" (D6).
      accumulationOverrides: input.accumulationOverrides ?? [],
      decumulationOverrides: input.decumulationOverrides ?? [],
    } as ProjectionInput);

    const retirementYear =
      baseEngineInput.retirementYear <= baseEngineInput.asOfDate.getFullYear()
        ? result.projectionByYear[0]
        : result.projectionByYear.find(
            (p) => p.year === baseEngineInput.retirementYear,
          );
    const nestEgg = retirementYear?.retirementBalance ?? 0;

    return {
      label: scenario.label,
      description: scenario.description,
      returnRate: scenario.returnRate,
      inflationRate: scenario.inflationRate,
      salaryGrowthRate: scenario.salaryGrowthRate,
      withdrawalRate: scenario.withdrawalRate,
      nestEggAtRetirement: roundToCents(nestEgg),
      sustainableWithdrawal: result.sustainableWithdrawal,
      failureAge: assessPlan(result).failureAge,
    };
  });
}
