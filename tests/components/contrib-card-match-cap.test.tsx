import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ContributionCard } from "@/components/contributions/contrib-card";
import type { RawContrib } from "@/components/paycheck/types";

// The card's inline match cap: the column stores a fraction (0.06), the
// form shows and takes a whole percent (6).
vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

const contrib: RawContrib = {
  id: 1,
  jobId: 10,
  personId: 1,
  accountType: "401k",
  subType: null,
  label: null,
  parentCategory: "Retirement",
  taxTreatment: "pre_tax",
  contributionMethod: "percent_of_salary",
  contributionValue: "15",
  employerMatchType: "percent_of_contribution",
  employerMatchValue: null,
  employerMatchRate: "0.5",
  employerMaxMatchPct: "0.06",
  employerMatchTaxTreatment: "pre_tax",
  hsaCoverageType: null,
  ownership: "individual",
  autoMaximize: false,
  isActive: true,
  targetAnnual: null,
  allocationPriority: 0,
  notes: null,
  performanceAccountId: null,
};

function renderCard() {
  const onUpdateContribution = vi.fn();
  render(
    <ContributionCard
      contrib={contrib}
      onUpdateContribution={onUpdateContribution}
      onToggleAutoMax={vi.fn()}
      onDeleteContribution={vi.fn()}
      _methodLabel={(m: string) => m}
      salary={100000}
      periodsPerYear={26}
      annualLimit={23000}
      siblingAnnualContributions={0}
      employerMatchAnnual={0}
    />,
  );
  fireEvent.click(screen.getByText(/^6(\.0+)?% of salary$/));
  return onUpdateContribution;
}

describe("contrib-card inline match cap", () => {
  it("prefills a stored 0.06 as 6", () => {
    renderCard();
    expect(screen.getByDisplayValue("6")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("0.06")).toBeNull();
  });

  it("saves a typed 7 as the fraction 0.07, not a 700% cap", () => {
    const onUpdateContribution = renderCard();
    const input = screen.getByDisplayValue("6");
    fireEvent.change(input, { target: { value: "7" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onUpdateContribution).toHaveBeenCalledWith(
      1,
      "employerMaxMatchPct",
      "0.07",
    );
  });

  it("saves a typed 3.5 as 0.035", () => {
    const onUpdateContribution = renderCard();
    const input = screen.getByDisplayValue("6");
    fireEvent.change(input, { target: { value: "3.5" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onUpdateContribution).toHaveBeenCalledWith(
      1,
      "employerMaxMatchPct",
      "0.035",
    );
  });

  it("saves nothing for an empty box, which keeps the cap", () => {
    const onUpdateContribution = renderCard();
    const input = screen.getByDisplayValue("6");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onUpdateContribution).not.toHaveBeenCalled();
  });
});
