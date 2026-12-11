import type { SimulationInputs } from "./mc-simulation-types";
import { formatCurrency, formatPercent } from "@/lib/utils/format";
import { AssumptionRow } from "./assumption-row";
import { InflationRiskRow, withdrawalRateRows } from "./mc-scenario-inputs";
import type { Dispatch, SetStateAction } from "react";
import { SpendingRaiseRow } from "./simulation-raise";
import { yearOfPlanAge } from "@/lib/pure/household/household-timeline";

export type ScenarioInputsProps = {
  draftInflationStdDev: string;
  editingInflation: boolean;
  /** The run's first year and age; none for a run with no years. */
  firstBand: { year: number; age: number } | undefined;
  inputs: SimulationInputs;
  numTrials: number;
  onInflationRiskChange: ((stdDev: number) => void) | undefined;
  setDraftInflationStdDev: Dispatch<SetStateAction<string>>;
  setEditingInflation: Dispatch<SetStateAction<boolean>>;
};

export function ScenarioInputs({
  firstBand,
  inputs,
  numTrials,
  ...inflationRiskEdit
}: ScenarioInputsProps) {
  const year = (age: number) =>
    firstBand ? String(yearOfPlanAge(firstBand, age)) : "—";
  return (
    <div>
      <div className="text-label text-muted mb-1 font-medium">
        Scenario Inputs
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs md:grid-cols-4">
        <AssumptionRow
          label="Withdrawals Start"
          value={year(inputs.retirementAge)}
        />
        <AssumptionRow label="Projection Through" value={year(inputs.endAge)} />
        <AssumptionRow
          label="Trials"
          value={numTrials.toLocaleString()}
          tip="Number of simulated market futures. More trials = more stable results. 1,000+ recommended; 2,500+ for precise tail estimates."
        />
        <AssumptionRow
          label="Starting Balance"
          value={formatCurrency(inputs.startingBalance)}
          tip="Total portfolio value across all accounts at the start of the projection."
        />
        <AssumptionRow
          label="Income (Salary + Bonus)"
          value={formatCurrency(inputs.salary)}
        />
        <AssumptionRow
          label="Base-Year Contributions"
          value={formatCurrency(inputs.annualContributions)}
        />
        <AssumptionRow
          label="Annual Expenses"
          value={formatCurrency(inputs.annualExpenses)}
          highlight={inputs.accumulationExpenseOverride != null}
        />
        <AssumptionRow
          label="Your Inflation (Baseline, and the Simulation's centre)"
          value={formatPercent(inputs.inflationRate, 1)}
          tip="Your yearly inflation rate: the Baseline grows by it every year, and each Simulation trial varies around it. Typical: the Fed targets 2%; the US average has been about 3%."
        />
        <InflationRiskRow inputs={inputs} {...inflationRiskEdit} />
        <SpendingRaiseRow inputs={inputs} />
        <AssumptionRow
          label="Blended Return"
          value={formatPercent(inputs.blendedReturn, 1)}
          tip="Weighted average expected return across all asset classes based on this year's allocation on the simulation's glide path. Typical range: 5-10% (bonds-heavy to equity-heavy)."
        />
        <AssumptionRow
          label="Blended Volatility"
          value={formatPercent(inputs.blendedVol, 1)}
          tip="Standard deviation of the mix's yearly return, counting how the asset classes move together. Higher = wider range of outcomes. Typical range: 8-16% (diversified to all-equity)."
        />
        {withdrawalRateRows(inputs)}
      </div>
    </div>
  );
}
