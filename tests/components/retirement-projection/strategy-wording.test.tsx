/**
 * The Simulation bar, its tiles and the withdrawal routing panel name the
 * strategy a stored key runs as (`runningStrategyConfig`): a key no current
 * strategy has runs as Fixed Real and is worded as Fixed Real.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SimulationBar } from "@/components/retirement-projection/simulation/mc-simulation-bar";
import { SimulationRunTiles } from "@/components/retirement-projection/simulation/mc-summary-tiles";
import { DecumulationConfig } from "@/components/retirement-projection/decumulation-config";
import {
  buildCategoryRecord,
  getDefaultDecumulationOrder,
} from "@/lib/config/account-types";

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: ({ text }: { text?: string }) => (
    <span data-testid="help-tip" title={text} />
  ),
}));

/** The tooltips' text, joined. */
const tips = () =>
  screen
    .queryAllByTestId("help-tip")
    .map((t) => t.getAttribute("title") ?? "")
    .join(" ");

/** The Simulation's inputs, as far as the bar reads them. */
const inputs = (withdrawalStrategy: string) => ({
  withdrawalStrategy,
  preset: "default",
  presetLabel: "Default",
  presetDescription: "Baseline assumptions.",
  taxMode: "simple",
  hasAssetClassOverrides: false,
  assetClasses: [{ id: 1, name: "US Stock", meanReturn: 0.08, stdDev: 0.15 }],
  currentAllocation: { 1: 1 },
  blendedReturn: 0.08,
  blendedVol: 0.15,
  withdrawalRate: 0.04,
  inflationRate: 0.025,
  inflationRisk: { stdDev: 0.01 },
  postRetirementInflationRate: 0.03,
  computedAt: null,
});

const firstSpendingYear = {
  year: 2055,
  withdrawalSized: true,
  spending: 60_000,
  projectedExpenses: 60_000,
  proRateFraction: 1,
};

describe("a stored strategy key is worded as the strategy it runs as", () => {
  it.each([
    ["guyton_klinger", "Guardrails (Guyton-Klinger)"],
    ["future_strategy", "Fixed Real"],
  ])("the Simulation bar names %s as %s", (key, label) => {
    render(
      <SimulationBar
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fields the bar reads
        si={inputs(key) as any}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fields the bar reads
        mcr={{ numTrials: 1000 } as any}
        result={null}
        deflate={(v: number) => v}
        dollarMode="real"
        handleRerun={vi.fn()}
        isRerunning={false}
        handleClearCache={vi.fn()}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fields the bar reads
        clearProjectionCacheMutation={{ isPending: false } as any}
        setShowAssumptions={vi.fn()}
      />,
    );
    expect(tips()).toContain(`the withdrawal strategy below (${label})`);
    expect(tips()).toContain(`your active strategy (${label})`);
  });

  it("the starting income tile names an unknown key as Fixed Real", () => {
    render(
      <SimulationRunTiles
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the year's fields the tile reads
        firstDecumYear={firstSpendingYear as any}
        deflate={(v: number) => v}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fields the tile reads
        si={inputs("future_strategy") as any}
        dollarMode="real"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fields the tile reads
        mcr={{ numTrials: 1000 } as any}
      />,
    );
    expect(tips()).toContain("ACTIVE withdrawal strategy (Fixed Real)");
  });

  it.each([
    ["guyton_klinger", true],
    ["future_strategy", false],
  ])("the routing panel's strategy line for %s shows: %s", (key, shown) => {
    render(
      <DecumulationConfig
        isPersonFiltered={false}
        personFilterName=""
        showDecumConfig={false}
        setShowDecumConfig={vi.fn()}
        withdrawalRoutingMode="bracket_filling"
        setWithdrawalRoutingMode={vi.fn()}
        withdrawalRoutingModeTouched
        withdrawalOrder={getDefaultDecumulationOrder()}
        setWithdrawalOrder={vi.fn()}
        withdrawalOrderTouched
        withdrawalSplitsTouched
        withdrawalSplits={buildCategoryRecord(() => 0.25)}
        setWithdrawalSplits={vi.fn()}
        withdrawalTaxPref={{}}
        setWithdrawalTaxPref={vi.fn()}
        activeSpendingStrategy={key}
      />,
    );
    // Fixed Real spends the Retirement budget as set: no strategy line.
    expect(
      screen.queryAllByText(/This section determines FROM WHICH/).length > 0,
    ).toBe(shown);
  });
});
