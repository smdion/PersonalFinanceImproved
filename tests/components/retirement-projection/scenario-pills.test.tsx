import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ScenarioPills } from "@/components/retirement-projection/projection-card/compute-zone";

// The Scenario group's HelpTip needs a Radix TooltipProvider the page mounts.
vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

const ageLabel = (age: number) => `${age - 39 + 2026} (Alex, ${age})`;

function renderPills(props: {
  coastFireAge: number | null;
  sameAsToday: boolean;
}) {
  render(
    <ScenarioPills
      coastFireAvailable
      ageLabel={ageLabel}
      projectionView="baseline"
      setProjectionView={() => {}}
      {...props}
    />,
  );
}

describe("ScenarioPills", () => {
  it("before the run, Coast FIRE (Today) is its own scenario", () => {
    renderPills({ coastFireAge: 45, sameAsToday: false });
    const today = screen.getByRole("button", { name: "Coast FIRE (Today)" });
    expect(today).toBeEnabled();
    expect(today).not.toHaveAttribute("title");
  });

  it("when the run's answer is today, Coast FIRE (Today) is disabled as the same scenario", () => {
    renderPills({ coastFireAge: null, sameAsToday: true });
    const today = screen.getByRole("button", { name: "Coast FIRE (Today)" });
    expect(today).toBeDisabled();
    expect(today.getAttribute("title")).toMatch(/same scenario/i);
  });
});
