/** RetirementSalaryCell: a retirement year's salary cell shows a split year's work pay. */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RetirementSalaryCell } from "@/components/retirement-projection/table/retirement-salary-cell";
import { RETIREMENT_SALARY_TOOLTIP } from "@/lib/config/display-labels";
import { formatCurrency } from "@/lib/utils/format";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types";

/** Renders 2027's cell under a person filter (`"all"` for the household),
 *  in nominal dollars; returns its text and its tooltip's. */
function cellOf(
  workPay: EngineDecumulationYear["workPay"],
  personFilter: "all" | number = "all",
) {
  render(
    <TooltipProvider>
      <table>
        <tbody>
          <tr>
            <RetirementSalaryCell
              yearRow={{ year: 2027, workPay }}
              state={{ personFilter, deflate: (amount) => amount }}
            />
          </tr>
        </tbody>
      </table>
    </TooltipProvider>,
  );
  const cell = screen.getByRole("cell");
  fireEvent.focus(cell);
  const tooltip = screen
    .getAllByRole("tooltip")
    .map((t) => t.textContent)
    .join(" ");
  return { text: cell.textContent, tooltip };
}

const twoEarners = { total: 50_000, byPerson: { 1: 30_000, 2: 20_000 } };

describe("RetirementSalaryCell", () => {
  it("a retired year with no work months shows no salary", () => {
    expect(cellOf(undefined)).toEqual({
      text: "---",
      tooltip: RETIREMENT_SALARY_TOOLTIP.none,
    });
  });

  it("a split year shows the household's work pay, not drawn for spending", () => {
    expect(cellOf(twoEarners)).toEqual({
      text: formatCurrency(50_000),
      tooltip: RETIREMENT_SALARY_TOOLTIP.workPay,
    });
  });

  it("under a person filter it shows that person's part", () => {
    expect(cellOf(twoEarners, 2).text).toBe(formatCurrency(20_000));
  });

  it("someone with no work months that year has no salary under their filter", () => {
    expect(cellOf(twoEarners, 3)).toEqual({
      text: "---",
      tooltip: RETIREMENT_SALARY_TOOLTIP.none,
    });
  });

  it("pay not kept per person is never shown as one person's", () => {
    expect(cellOf({ total: 50_000 }, 1)).toEqual({
      text: "---",
      tooltip: RETIREMENT_SALARY_TOOLTIP.notByPerson,
    });
  });
});
