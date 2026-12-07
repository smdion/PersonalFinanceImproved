/**
 * A financed large purchase keeps its typed down payment and loan rate
 * from their digits (a saved scenario stores them): 39.3% as 0.393 and
 * 1.1% as 0.011, not 0.39299999999999996 and 0.011000000000000001.
 */
import { describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { RelocationLargePurchases } from "@/components/tools/relocation/large-purchases";

vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

type Props = ComponentProps<typeof RelocationLargePurchases>;

const result: Props["result"] = {
  currentAnnualExpenses: 48000,
  relocationAnnualExpenses: 54000,
  annualExpenseDelta: 6000,
  monthlyExpenseDelta: 500,
  percentExpenseIncrease: 0.125,
  currentSavingsRate: 0.25,
  relocationSavingsRate: 0.23,
  savingsRateDrop: 0.02,
  currentFiTarget: 1000000,
  relocationFiTarget: 1150000,
  additionalNestEggNeeded: 150000,
  currentFiAge: 55,
  relocationFiAge: 57,
  fiAgeDelay: 2,
  currentFiYear: 2041,
  relocationFiYear: 2043,
  recommendedPortfolioToRelocate: 800000,
  earliestRelocateAge: 45,
  earliestRelocateYear: 2031,
  totalLargePurchasePortfolioHit: 0,
  steadyStateMonthlyFromPurchases: 0,
  retirementAge: 65,
  projectionByYear: [],
  warnings: [],
  reasons: [],
};

describe("RelocationLargePurchases", () => {
  it("adds a financed purchase with its rates from their digits", () => {
    const setRelocLargePurchases = vi.fn();
    render(
      <RelocationLargePurchases
        result={result}
        relocLargePurchases={[]}
        setRelocLargePurchases={setRelocLargePurchases}
        purchaseForm={{
          name: "Example car",
          purchasePrice: "30000",
          purchaseYear: "2030",
          financed: true,
          downPaymentPercent: "39.3",
          loanRate: "1.1",
          loanTermYears: "5",
          ongoingMonthlyCost: "",
          saleProceeds: "",
        }}
        setPurchaseForm={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("+ Add Purchase"));
    fireEvent.click(screen.getByText("Add Purchase"));
    expect(setRelocLargePurchases.mock.calls[0]![0]([])).toEqual([
      expect.objectContaining({ downPaymentPercent: 0.393, loanRate: 0.011 }),
    ]);
  });
});
