/**
 * The relocation budget selectors' Custom monthly amount refuses a negative amount.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RelocationBudgetSelectors } from "@/components/tools/relocation/budget-selectors";

const profile = {
  id: 1,
  name: "Home",
  isActive: true,
  columnLabels: ["Standard"],
  columnMonths: null,
  columnTotals: [2000],
  weightedAnnualTotal: null,
};

function renderSelectors() {
  const setCurrent = vi.fn();
  const setTarget = vi.fn();
  render(
    <TooltipProvider>
      <RelocationBudgetSelectors
        budgetInfo={{
          currentProfiles: [profile],
          relocationProfiles: [profile],
        }}
        effectiveCurrentProfileId={1}
        setRelocCurrentProfileId={vi.fn()}
        relocCurrentCol={0}
        setRelocCurrentCol={vi.fn()}
        relocCurrentOverride=""
        setRelocCurrentOverride={setCurrent}
        effectiveTargetProfileId={1}
        setRelocTargetProfileId={vi.fn()}
        relocTargetCol={0}
        setRelocTargetCol={vi.fn()}
        relocTargetOverride=""
        setRelocTargetOverride={setTarget}
        contributionProfiles={[]}
        effectiveCurrentContributionProfileId={null}
        setRelocCurrentContributionProfileId={vi.fn()}
        effectiveTargetContributionProfileId={null}
        setRelocTargetContributionProfileId={vi.fn()}
        currentContribProfile={null}
        relocationContribProfile={null}
      />
    </TooltipProvider>,
  );
  return { setCurrent, setTarget };
}

describe("RelocationBudgetSelectors Custom amount", () => {
  it("takes $0 and more, and refuses a negative amount", () => {
    const { setCurrent, setTarget } = renderSelectors();
    const current = screen.getByLabelText(
      "Current budget custom monthly amount",
    );
    const target = screen.getByLabelText(
      "Relocation budget custom monthly amount",
    );
    fireEvent.change(current, { target: { value: "-50" } });
    fireEvent.change(target, { target: { value: "-1" } });
    expect(setCurrent).not.toHaveBeenCalled();
    expect(setTarget).not.toHaveBeenCalled();
    fireEvent.change(current, { target: { value: "0" } });
    fireEvent.change(target, { target: { value: "2500" } });
    expect(setCurrent).toHaveBeenCalledWith("0");
    expect(setTarget).toHaveBeenCalledWith("2500");
  });
});
