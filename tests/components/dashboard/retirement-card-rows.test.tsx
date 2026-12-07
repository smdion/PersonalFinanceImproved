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
const coastRowFor = (
  sim: Partial<SimPeek["result"]> | null,
  baseline: Partial<Baseline["result"]> = {
    status: "found",
    coastFireAge: 55,
    retired: false,
  },
) =>
  render(
    renderCoastFireRow({ result: sim } as SimPeek, age, {
      result: baseline,
    } as Baseline),
  );

describe("the Coast FIRE row's answer, worded as the Retirement card words it", () => {
  it("marks Baseline's answer as Baseline's before the Simulation runs", () => {
    coastRowFor(null);
    expect(screen.getByText("Baseline: age 55")).toBeTruthy();
    expect(screen.getByText("(simulated: not run yet)")).toBeTruthy();
  });

  it("names no run state when the Simulation isn't set up", () => {
    render(
      renderCoastFireRow(
        { result: null, notConfigured: "no_presets" } as SimPeek,
        age,
        {
          result: { status: "found", coastFireAge: 55, retired: false },
        } as Baseline,
      ),
    );
    expect(screen.getByText("Baseline: age 55")).toBeTruthy();
    expect(screen.queryByText(/simulated:/)).toBeNull();
  });

  it("says Baseline's 'already' plainly, not as a final answer", () => {
    coastRowFor(null, { status: "already_coast", coastFireAge: 40 });
    expect(screen.getByText("Baseline: already there")).toBeTruthy();
    expect(screen.queryByText(/Already Coast/)).toBeNull();
  });

  it("shows the later of the two answers once the Simulation has run", () => {
    coastRowFor({ status: "found", coastFireAge: 58, retired: false });
    expect(screen.getByText("age 58")).toBeTruthy();
    expect(screen.getByText("(simulated: age 58)")).toBeTruthy();
  });

  it("shows the Simulation's age when Baseline alone says already", () => {
    coastRowFor(
      { status: "found", coastFireAge: 48, retired: false },
      { status: "already_coast", coastFireAge: 40 },
    );
    expect(screen.getByText("age 48")).toBeTruthy();
    expect(screen.queryByText(/Already Coast/)).toBeNull();
  });
});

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
