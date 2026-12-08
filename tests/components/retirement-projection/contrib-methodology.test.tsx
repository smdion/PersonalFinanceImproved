/* eslint-disable no-restricted-syntax -- as unknown as builds the page state from only what the specs table reads */
/** The contribution specs table's Scaling column says how the engine grows
 *  each row: the spec's `growth`, not the account type alone. */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ContributionMethodologySection } from "@/components/retirement-projection/table/projection-table-contrib-methodology";
import type { ProjectionState } from "@/components/retirement-projection/projection-table-types";

type Spec = NonNullable<ProjectionState["contribSpecs"]>[number];

const spec = (
  category: string,
  method: string,
  growth: Spec["growth"],
): Spec => ({
  category,
  name: "The row",
  method,
  value: method === "percent_of_salary" ? 0.06 : 6000,
  baseAnnual: 6000,
  taxTreatment: category === "brokerage" ? "after_tax" : "pre_tax",
  ownerName: null,
  growth,
  taxTypeText: category === "brokerage" ? "After-Tax" : "Traditional",
});

function cellsOf(row: Spec) {
  const state = {
    showModels: true,
    setShowModels: () => {},
    setShowValidation: () => {},
    setShowAccumMethodology: () => {},
    setShowDecumMethodology: () => {},
    withdrawalRoutingMode: "waterfall",
    withdrawalOrder: [],
    personFilter: "all",
    isPersonFiltered: false,
    personFilterName: "",
    realDefaults: null,
    contribSpecs: [row],
    result: { projectionByYear: [], warnings: [] },
    deflate: (amount: number) => amount,
  } as unknown as ProjectionState;
  render(
    <TooltipProvider>
      <ContributionMethodologySection state={state} />
    </TooltipProvider>,
  );
  return [
    ...screen.getByText(row.name).closest("tr")!.querySelectorAll("td"),
  ].map((cell) => cell.textContent ?? "");
}

const scalingOf = (row: Spec) => cellsOf(row).at(-1);

it("the Tax Type column shows the spec's tax type text, an HSA's coverage included", () => {
  const hsa = {
    ...spec("hsa", "fixed_monthly", "none"),
    taxTypeText: "HSA · Family",
  };
  expect(cellsOf({ ...hsa, taxTreatment: "hsa" })[1]).toBe("HSA · Family");
});

describe("the specs table's Scaling column", () => {
  const percent = "percent_of_salary";
  const dollars = "fixed_monthly";
  it.each([
    ["401k", percent, "pay", "Salary + IRS cap"],
    ["brokerage", percent, "pay", "Scales w/ salary"],
    ["401k", dollars, "irs_limits", "Scales w/ IRS limits"],
    ["401k", dollars, "none", "Fixed"],
    ["brokerage", dollars, "pay", "Scales w/ salary"],
    ["brokerage", dollars, "irs_limits", "Scales w/ IRS limits"],
    ["brokerage", dollars, "none", "Fixed"],
  ] as const)("%s, %s, growth %s: %s", (category, method, growth, label) => {
    expect(scalingOf(spec(category, method, growth))).toBe(label);
  });
});
