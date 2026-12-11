/**
 * Smoke test for the savings contribution grid (v0.10.4 commit 5b, before
 * 8 gives its cells a keyboard path): funds as columns and months as rows
 * render, a month's label opens that month, and an edited default
 * contribution reaches onGoalUpdateMulti, the input the page sends to
 * savings.savingsGoals.update.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { ContributionGrid } from "@/components/savings/contribution-grid";
import type { GoalProjection } from "@/components/savings/types";
import { buildSavingsPool } from "@/lib/pure/savings/savings-capacity";

const monthDates = [new Date(2026, 3, 1), new Date(2026, 4, 1)];

function goal(goalId: number, name: string, monthly: number): GoalProjection {
  return {
    name,
    goalId,
    current: 100,
    target: 6000,
    targetMode: "fixed",
    monthlyAllocation: monthly,
    monthlyAllocations: [monthly, monthly],
    balances: [100 + monthly, 100 + monthly * 2],
    monthEvents: [null, null],
    hasOverride: [false, false],
  };
}

/** Vacation is $300, or a % goal at `vacationPercent` of what the $200 car leaves. */
function mount(vacationPercent: string | null = null) {
  const vacation = vacationPercent === null ? 300 : 180;
  const row = (id: number, percent: string | null, monthly: number) => ({
    id,
    isActive: true,
    allocationPercent: percent,
    monthlyContribution: String(monthly),
  });
  const props = {
    goalProjections: [goal(1, "Vacation", vacation), goal(2, "New car", 200)],
    monthDates,
    totalMonthlyAllocation: 200 + vacation,
    pool: buildSavingsPool(
      [row(1, vacationPercent, vacation), row(2, null, 200)],
      500,
    ),
    monthlyPools: [500, 500],
    onGoalUpdate: vi.fn(),
    onGoalUpdateMulti: vi.fn(),
    onEditMonth: vi.fn(),
    canEdit: true,
  };
  render(<ContributionGrid {...props} />);
  return props;
}

describe("ContributionGrid", () => {
  it("shows funds as columns and months as rows", () => {
    mount();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Vacation")).toBeTruthy();
    expect(within(table).getByText("New car")).toBeTruthy();
    expect(within(table).getByText("Default /mo")).toBeTruthy();
    expect(within(table).getByText("Apr 1 '26")).toBeTruthy();
    expect(within(table).getByText("May 1 '26")).toBeTruthy();
    expect(
      within(table).getAllByTitle(
        "Click to change default monthly contribution",
      ),
    ).toHaveLength(2);
  });

  it("opens a month from its label", () => {
    const props = mount();
    fireEvent.click(screen.getByText("May 1 '26"));
    expect(props.onEditMonth).toHaveBeenCalledWith(monthDates[1]);
  });

  it("keeps a $ goal a $ goal when its dollars are edited", () => {
    const props = mount();
    const [vacation] = screen.getAllByTitle(
      "Click to change default monthly contribution",
    );
    fireEvent.click(vacation!);
    const input = screen.getByDisplayValue("300");
    fireEvent.change(input, { target: { value: "400" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onGoalUpdateMulti).toHaveBeenCalledWith(1, {
      monthlyContribution: "400.00",
      allocationPercent: null,
    });
  });

  it("keeps a % goal a % goal: its dollars become a percent of what the $ goals leave", () => {
    // 500 − the $200 car = 300; 240 of 300 = 80%.
    const props = mount("60");
    fireEvent.click(screen.getByText("· 60%"));
    const input = screen.getByDisplayValue("180");
    fireEvent.change(input, { target: { value: "240" } });
    expect(screen.getByDisplayValue("80.0")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onGoalUpdateMulti).toHaveBeenCalledWith(1, {
      monthlyContribution: "240.00",
      allocationPercent: "80.000",
    });
  });

  it("makes a goal a % goal when its percent is typed, at its fill amount", () => {
    // The car turns into 25% of what the $300 vacation leaves: 25% × 200 = 50.
    const props = mount();
    const [, car] = screen.getAllByTitle(
      "Click to change default monthly contribution",
    );
    fireEvent.click(car!);
    const input = screen.getByLabelText("New car default percent of the pool");
    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onGoalUpdateMulti).toHaveBeenCalledWith(2, {
      monthlyContribution: "50.00",
      allocationPercent: "25.000",
    });
  });
});
