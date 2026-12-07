import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  renderCoastFireRow,
  renderWithdrawalRow,
} from "@/components/dashboard/retirement-card-rows";

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: ({ text }: { text?: string }) => <span title={text} />,
}));

type Settings = Parameters<typeof renderWithdrawalRow>[0];
const rowFor = (withdrawalStrategy: string) =>
  render(renderWithdrawalRow({ withdrawalStrategy } as Settings, 40000));

describe("the baseline withdrawal row's strategy", () => {
  it("names the strategy a stored key runs as", () => {
    rowFor("guyton_klinger");
    expect(
      screen.getByText(/Guardrails \(Guyton-Klinger\), varies/),
    ).toBeTruthy();
  });

  it("names Fixed Real, not a varying strategy, for a key no strategy has", () => {
    rowFor("retired_strategy");
    expect(screen.getByText(/\(Fixed Real\)/)).toBeTruthy();
    expect(screen.queryByText(/varies/)).toBeNull();
  });
});

type SimPeek = NonNullable<Parameters<typeof renderCoastFireRow>[0]>;
type Baseline = Parameters<typeof renderCoastFireRow>[2];
const age = (a: number) => `age ${a}`;
const coastRowFor = (sim: Partial<SimPeek["result"]>) =>
  render(
    renderCoastFireRow({ result: sim } as SimPeek, age, {
      result: { status: "found", coastFireAge: 55, retired: false },
    } as Baseline),
  );

describe("the Coast FIRE row's simulated verdict", () => {
  it("says a retiree's unreachable Simulation verdict is the plan failing", () => {
    coastRowFor({ status: "unreachable", coastFireAge: null, retired: true });
    expect(
      screen.getByText(/simulated: Already retired: the plan doesn't pass/),
    ).toBeTruthy();
  });

  it("keeps 'Not reachable' for a household still working", () => {
    coastRowFor({ status: "unreachable", coastFireAge: null, retired: false });
    expect(screen.getByText(/simulated: Not reachable/)).toBeTruthy();
  });
});
