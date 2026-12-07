/**
 * The relocation year-adjustment form's labels reach their fields, and its chips name their source.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RelocationYearAdjustments } from "@/components/tools/relocation/year-adjustments";
import { expectLabelReachesControl } from "./label-click";

describe("RelocationYearAdjustments labels", () => {
  it("clicking Year, Source, Monthly Expenses and Notes reaches each field", () => {
    render(
      <RelocationYearAdjustments
        budgetInfo={{ relocationProfiles: [] } as never}
        relocYearAdjustments={[]}
        setRelocYearAdjustments={vi.fn()}
        relocAdjMode="manual"
        setRelocAdjMode={vi.fn()}
        relocAdjForm={{
          year: "2030",
          monthlyExpenses: "",
          profileId: "",
          budgetColumn: "",
          notes: "",
        }}
        setRelocAdjForm={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("+ Add Adjustment"));
    for (const name of ["Year", "Source", "Monthly Expenses", "Notes"])
      expectLabelReachesControl(name);
  });

  it("shows an adjustment naming a deleted Budget Profile as missing, not $0", () => {
    render(
      <RelocationYearAdjustments
        budgetInfo={{ relocationProfiles: [] } as never}
        relocYearAdjustments={[
          {
            id: "a",
            year: 2030,
            monthlyExpenses: 0,
            budget: { profileId: 99, column: null },
          },
        ]}
        setRelocYearAdjustments={vi.fn()}
        relocAdjMode="manual"
        setRelocAdjMode={vi.fn()}
        relocAdjForm={{
          year: "2031",
          monthlyExpenses: "",
          profileId: "",
          budgetColumn: "",
          notes: "",
        }}
        setRelocAdjForm={vi.fn()}
      />,
    );
    expect(screen.getByText(/Budget Profile not found/)).toBeTruthy();
    expect(screen.queryByText(/\$0\.00\/mo/)).toBeNull();
  });

  it("shows an adjustment naming a Budget Profile without its column as having no column, not the first one", () => {
    render(
      <RelocationYearAdjustments
        budgetInfo={
          {
            relocationProfiles: [
              { id: 7, name: "New City", columnLabels: ["Lean", "Full"] },
            ],
          } as never
        }
        relocYearAdjustments={[
          {
            id: "a",
            year: 2030,
            monthlyExpenses: 0,
            budget: { profileId: 7, column: null },
          },
        ]}
        setRelocYearAdjustments={vi.fn()}
        relocAdjMode="manual"
        setRelocAdjMode={vi.fn()}
        relocAdjForm={{
          year: "2031",
          monthlyExpenses: "",
          profileId: "",
          budgetColumn: "",
          notes: "",
        }}
        setRelocAdjForm={vi.fn()}
      />,
    );
    expect(screen.getByText(/New City, no column/)).toBeTruthy();
    expect(screen.queryByText(/New City \/ Lean/)).toBeNull();
  });

  it("shows a stored adjustment typed below $0 as spending the budget, with its amount", () => {
    render(
      <RelocationYearAdjustments
        budgetInfo={{ relocationProfiles: [] } as never}
        relocYearAdjustments={[{ id: "a", year: 2030, monthlyExpenses: -200 }]}
        setRelocYearAdjustments={vi.fn()}
        relocAdjMode="manual"
        setRelocAdjMode={vi.fn()}
        relocAdjForm={{
          year: "2031",
          monthlyExpenses: "",
          profileId: "",
          budgetColumn: "",
          notes: "",
        }}
        setRelocAdjForm={vi.fn()}
      />,
    );
    expect(
      screen.getByText("2030: -$200.00/mo, below $0: spends the budget"),
    ).toBeTruthy();
  });
});
