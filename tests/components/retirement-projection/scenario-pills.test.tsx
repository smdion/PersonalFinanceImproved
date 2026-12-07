import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ScenarioPills } from "@/components/retirement-projection/projection-card/compute-zone";
import {
  coastFireScenarioRun,
  scenarioHelpLines,
  type CoastFireScenarioRun,
} from "@/lib/config/display-labels/coast-fire-run";

// The Scenario group's HelpTip needs a Radix TooltipProvider the page mounts.
vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

const ageLabel = (age: number) => `${age - 39 + 2026} (Alex, ${age})`;

function renderPills(coastFireRun: CoastFireScenarioRun) {
  render(
    <ScenarioPills
      coastFireAvailable
      ageLabel={ageLabel}
      coastFireRun={coastFireRun}
      projectionView="baseline"
      setProjectionView={() => {}}
    />,
  );
}

describe("the Scenario help", () => {
  it("says Coast FIRE loads in the background only with its prefetch setting on", () => {
    const initialRate = scenarioHelpLines(true).find((line) =>
      line.startsWith("Initial Rate:"),
    );
    expect(initialRate).not.toMatch(/preloaded in the background like/);
    expect(initialRate).toMatch(/Always prefetch Coast FIRE simulations/);
  });

  it("names no year in Coast FIRE's line, available or not", () => {
    for (const available of [true, false])
      expect(scenarioHelpLines(available)[1]).toMatch(/^Coast FIRE: /);
  });

  it("says the button names the simulation's own answer, which the card can show later", () => {
    expect(scenarioHelpLines(true)[1]).toMatch(/simulation's own answer/);
  });
});

describe("coastFireScenarioRun", () => {
  it("reads the Simulation's own answer, and none before the run", () => {
    expect(coastFireScenarioRun(undefined)).toBeNull();
    expect(coastFireScenarioRun({ status: "found", coastFireAge: 45 })).toBe(
      45,
    );
    expect(
      coastFireScenarioRun({ status: "already_coast", coastFireAge: 39 }),
    ).toBe("today");
    expect(
      coastFireScenarioRun({ status: "unreachable", coastFireAge: null }),
    ).toBe("unreachable");
  });
});

describe("ScenarioPills", () => {
  it("before the run, Coast FIRE names no year and Coast FIRE (Today) is its own scenario", () => {
    renderPills(null);
    expect(screen.getByRole("button", { name: "Coast FIRE" })).toBeEnabled();
    const today = screen.getByRole("button", { name: "Coast FIRE (Today)" });
    expect(today).toBeEnabled();
    expect(today).not.toHaveAttribute("title");
  });

  it("after the run, Coast FIRE names the run's year and whose age, with no nested brackets", () => {
    renderPills(45);
    expect(
      screen.getByRole("button", { name: "Coast FIRE 2032 (Alex, 45)" }),
    ).toBeEnabled();
  });

  it("when the run's answer is today, Coast FIRE reads today and Coast FIRE (Today) is disabled as the same scenario", () => {
    renderPills("today");
    expect(
      screen.getByRole("button", { name: "Coast FIRE today" }),
    ).toBeEnabled();
    const today = screen.getByRole("button", { name: "Coast FIRE (Today)" });
    expect(today).toBeDisabled();
    expect(today.getAttribute("title")).toMatch(/same scenario/i);
  });

  it("when the run says not reachable, Coast FIRE says so, not the label it had before the run", () => {
    renderPills("unreachable");
    expect(
      screen.getByRole("button", { name: "Coast FIRE: not reachable" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Coast FIRE (Today)" }),
    ).toBeEnabled();
  });
});
