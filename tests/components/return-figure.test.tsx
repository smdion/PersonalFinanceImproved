/** A year's return cell and its note (household/C35's display side). Invented figures. */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { ReturnFigure } from "@/components/performance/return-figure";

const row = (
  annualReturnPct: number | null,
  beginningBalance: number,
  distributions = 0,
) => ({
  annualReturnPct,
  beginningBalance,
  totalContributions: 0,
  distributions,
  fees: 0,
  rollovers: 0,
});

const renderFigure = (props: Parameters<typeof ReturnFigure>[0]) =>
  render(
    <TooltipProvider>
      <ReturnFigure {...props} />
    </TooltipProvider>,
  );

describe("ReturnFigure", () => {
  it("shows a return on capital below zero as computed, with its note", () => {
    renderFigure({ row: row(-4_000 / 1_500, 1_000, 5_000) });
    expect(screen.getByText("-266.7%", { exact: false })).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        /Large withdrawals make this % unreliable.*Linked returns leave this year out/,
      ),
    ).toBeInTheDocument();
  });

  it("shows a dash with a note when the capital is zero", () => {
    renderFigure({ row: row(null, 1_000, 2_000) });
    expect(screen.getByText("—", { exact: false })).toBeInTheDocument();
    expect(screen.getByLabelText(/^No return/)).toBeInTheDocument();
  });

  it("leaves the linking clause off a row linked returns don't read", () => {
    renderFigure({ row: row(null, 1_000, 2_000), linked: false });
    expect(screen.getByLabelText(/^No return/)).not.toHaveAccessibleName(
      /Linked returns/,
    );
  });

  it("adds no note on capital above zero", () => {
    renderFigure({ row: row(0.1, 1_000) });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
