/**
 * Tests for SimulationAssumptions' withdrawal-rate tooltip branching.
 * Focused on the exact bug class: text must be keyed off the strategy's
 * `spendingRule` year 1 (the real budget-seeded-vs-balance-derived split), so
 * Guyton-Klinger reads as budget-seeded: its spending starts from the
 * Retirement budget and is guardrail-adjusted every year.
 */
import { describe, it, expect, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { SimulationAssumptions } from "@/components/retirement-projection/simulation/mc-simulation-assumptions";
import { InflationRiskRow } from "@/components/retirement-projection/simulation/mc-scenario-inputs";
import { ReturnClampSection } from "@/components/retirement-projection/simulation/mc-bounds";
import { useSimulationAssumptionDrafts } from "@/components/retirement-projection/simulation/use-simulation-assumption-drafts";
import type { SimulationInputs } from "@/components/retirement-projection/simulation/mc-simulation-types";

// HelpTip needs a Radix TooltipProvider ancestor this component doesn't
// supply on its own — stub it to render `text` as a queryable title, same
// pattern as overrides-panel.test.tsx / projection-splits.test.tsx.
vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: ({ text }: { text?: string }) => (
    <span data-testid="help-tip" title={text} />
  ),
}));

// A run whose first year is 2020, at age 45 (baseInputs' current age).
const FIRST_BAND = { year: 2020, age: 45 };

function baseInputs(
  overrides: Partial<SimulationInputs> = {},
): SimulationInputs {
  return {
    seed: null,
    computedAt: null,
    withdrawalStrategy: "fixed",
    currentAge: 45,
    retirementAge: 65,
    endAge: 95,
    startingBalance: 500000,
    annualContributions: 20000,
    annualExpenses: 60000,
    inflationRate: 0.025,
    salary: 150000,
    assetClasses: [{ id: 1, name: "US Stock", meanReturn: 0.08, stdDev: 0.15 }],
    dbAssetClasses: [
      { id: 1, name: "US Stock", meanReturn: 0.08, stdDev: 0.15 },
    ],
    currentAllocation: { 1: 1 },
    glidePathAges: [45],
    glidePath: [{ age: 45, allocations: { 1: 1 } }],
    preset: "default",
    presetLabel: "Default",
    presetDescription: "Baseline assumptions",
    blendedReturn: 0.08,
    blendedVol: 0.15,
    inflationRisk: { stdDev: 0.01 },
    postRetirementInflationRate: 0.03,
    withdrawalRate: 0.04,
    taxMode: "simple",
    hasAssetClassOverrides: false,
    correlations: [],
    returnClampMin: -1,
    returnClampMax: 1,
    returnMultiplier: 1,
    volMultiplier: 1,
    ...overrides,
  };
}

describe("SimulationAssumptions — withdrawal rate tooltip", () => {
  it("labels Guyton-Klinger as budget-seeded, not balance-derived", () => {
    render(
      <SimulationAssumptions
        firstBand={FIRST_BAND}
        inputs={baseInputs({ withdrawalStrategy: "guyton_klinger" })}
        numTrials={200}
      />,
    );
    const trigger = screen.getByTitle(
      /Retirement budget, adjusted by guardrails/,
    );
    expect(trigger).toBeInTheDocument();
    // Must NOT get the balance-derived claim — GK has no "actual rate" in
    // Strategy Params, and it doesn't compute balance × rate.
    expect(
      screen.queryByTitle(
        /computes withdrawals as a percentage of your portfolio balance directly/,
      ),
    ).not.toBeInTheDocument();
  });

  it("labels Constant Percentage as balance-derived", () => {
    render(
      <SimulationAssumptions
        firstBand={FIRST_BAND}
        inputs={baseInputs({ withdrawalStrategy: "constant_percentage" })}
        numTrials={200}
      />,
    );
    expect(
      screen.getByTitle(
        /computes withdrawals as a percentage of your portfolio balance directly/,
      ),
    ).toBeInTheDocument();
  });

  it("labels RMD-Based Spending with the IRS-formula tip", () => {
    render(
      <SimulationAssumptions
        firstBand={FIRST_BAND}
        inputs={baseInputs({ withdrawalStrategy: "rmd_spending" })}
        numTrials={200}
      />,
    );
    expect(
      screen.getByTitle(/computes withdrawals from the IRS RMD factor/),
    ).toBeInTheDocument();
  });

  it("Fixed strategy shows the budget-driven reference-rate tip", () => {
    render(
      <SimulationAssumptions
        firstBand={FIRST_BAND}
        inputs={baseInputs()}
        numTrials={200}
      />,
    );
    expect(
      screen.getByTitle(
        /Your actual spending is driven by the Retirement budget/,
      ),
    ).toBeInTheDocument();
  });

  it("a stored key no strategy has reads as Fixed, the strategy it runs as", () => {
    render(
      <SimulationAssumptions
        firstBand={FIRST_BAND}
        inputs={baseInputs({ withdrawalStrategy: "retired_strategy" })}
        numTrials={200}
      />,
    );
    expect(screen.getByText("Withdrawal Rate")).toBeInTheDocument();
    expect(screen.queryByText("Spending Strategy")).not.toBeInTheDocument();
  });
});

describe("SimulationAssumptions — Scenario Inputs years", () => {
  it("Withdrawals Start and Projection Through count from the run's first year, not the clock's", () => {
    render(
      <SimulationAssumptions
        inputs={baseInputs()}
        numTrials={200}
        firstBand={FIRST_BAND}
      />,
    );
    expect(screen.getByText("2040")).toBeInTheDocument();
    expect(screen.getByText("2070")).toBeInTheDocument();
  });

  it("a run with no years shows both as missing", () => {
    render(
      <SimulationAssumptions
        inputs={baseInputs()}
        numTrials={200}
        firstBand={undefined}
      />,
    );
    for (const label of ["Withdrawals Start", "Projection Through"])
      expect(screen.getByText(label).parentElement).toHaveTextContent(
        `${label}—`,
      );
  });
});

// 1.1 / 100 is 0.011000000000000001 and 39.3 / 100 is 0.39299999999999996.
describe("Simulation settings save a typed percent from its digits", () => {
  it("the inflation spread: 1.1% saves 0.011", () => {
    const onInflationRiskChange = vi.fn();
    render(
      <InflationRiskRow
        draftInflationStdDev="1.1"
        editingInflation
        inputs={baseInputs()}
        onInflationRiskChange={onInflationRiskChange}
        setDraftInflationStdDev={vi.fn()}
        setEditingInflation={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("OK"));
    expect(onInflationRiskChange).toHaveBeenCalledWith(0.011);
  });

  it("the return clamp bounds: -39.3% and 60.7% save -0.393 and 0.607", () => {
    const onClampBoundsChange = vi.fn();
    render(
      <ReturnClampSection
        draftClampMin="-39.3"
        draftClampMax="60.7"
        editingClamps
        inputs={baseInputs({ preset: "custom" })}
        onClampBoundsChange={onClampBoundsChange}
        setDraftClampMax={vi.fn()}
        setDraftClampMin={vi.fn()}
        setEditingClamps={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("Apply"));
    expect(onClampBoundsChange).toHaveBeenCalledWith(-0.393, 0.607);
  });

  it("an asset class's return and volatility: 1.1% and 39.3% save 0.011 and 0.393", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() =>
      useSimulationAssumptionDrafts(baseInputs(), onChange, undefined),
    );
    act(() => result.current.setDraftReturns({ 1: "1.1" }));
    act(() => result.current.setDraftVols({ 1: "39.3" }));
    act(() => result.current.applyEdits());
    expect(onChange).toHaveBeenCalledWith([
      { id: 1, meanReturn: 0.011, stdDev: 0.393 },
    ]);
  });
});
