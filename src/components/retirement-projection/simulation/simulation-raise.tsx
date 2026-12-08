import { runningStrategyConfig } from "@/lib/config/stored-withdrawal-strategy";
import {
  RAISE_WORDS,
  spendingRaiseHelp,
  spendingRaiseText,
} from "@/lib/config/display-labels";
import { AssumptionRow } from "./assumption-row";

type RaiseInputs = {
  withdrawalStrategy: string;
  inflationRate: number;
  postRetirementInflationRate: number;
};

/** The Simulation's spending raise as its screens show it: undefined when the strategy grows no
 *  spending by a raise; null when it follows inflation (the run reports a blank raise as the
 *  inflation rate, and a raise equal to it grows spending the same way). */
export function simulationSpendingRaise(
  inputs: RaiseInputs,
): number | null | undefined {
  const { laterYears } = runningStrategyConfig(
    inputs.withdrawalStrategy,
  ).spendingRule;
  if (laterYears !== "raise") return undefined;
  return inputs.postRetirementInflationRate === inputs.inflationRate
    ? null
    : inputs.postRetirementInflationRate;
}

/** The run's inflation spread, or undefined when inflation doesn't vary. */
export const simulationSpread = (inputs: {
  inflationRisk: { stdDev: number };
}) =>
  inputs.inflationRisk.stdDev > 0 ? inputs.inflationRisk.stdDev : undefined;

/** The Assumptions panel's spending raise row, beside inflation. */
export function SpendingRaiseRow({
  inputs,
}: {
  inputs: RaiseInputs & { inflationRisk: { stdDev: number } };
}) {
  const raise = simulationSpendingRaise(inputs);
  if (raise === undefined) return null;
  return (
    <AssumptionRow
      label={RAISE_WORDS.spending}
      value={spendingRaiseText(raise, simulationSpread(inputs))}
      tip={spendingRaiseHelp(inputs.inflationRate)}
    />
  );
}
