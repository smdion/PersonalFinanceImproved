import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { GoalStatusTable } from "@/app/(dashboard)/brokerage/brokerage-goal-status";
import { BROKERAGE_GOAL_WITHDRAWAL_HELP } from "@/lib/config/display-labels/savings";

// HelpTip renders a Radix Tooltip, which needs a TooltipProvider; its text is
// what this test reads.
vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: ({ text }: { text?: string }) => (
    <span data-testid="help">{text}</span>
  ),
}));

describe("GoalStatusTable", () => {
  it("the Withdrawal column says it is the target plus the sale's tax", () => {
    render(
      <GoalStatusTable
        goals={[
          {
            id: 1,
            name: "Boat",
            targetAmount: 10_000,
            targetYear: 2030,
            projectedBalance: 40_000,
            actualWithdrawal: 10_500,
            taxCost: 500,
            funded: true,
            shortfall: 0,
          },
        ]}
      />,
    );
    const header = screen.getByRole("columnheader", { name: /Withdrawal/ });
    expect(within(header).getByTestId("help").textContent).toBe(
      BROKERAGE_GOAL_WITHDRAWAL_HELP,
    );
    expect(BROKERAGE_GOAL_WITHDRAWAL_HELP).toMatch(/capital gains tax/);
    expect(screen.getByText("$10,500.00")).toBeTruthy();
  });
});
