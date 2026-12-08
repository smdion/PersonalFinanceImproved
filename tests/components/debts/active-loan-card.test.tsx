/** A loan's card, the refinance chain and the Dashboard's payoff bar read a reached Paid Off
 *  Date as the end of the loan. */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ActiveLoanCard } from "@/components/debts/active-loan-card";
import { MortgagePayoff } from "@/components/dashboard/mortgage-payoff";
import { RefinanceImpact } from "@/components/debts/refinance-impact";
import type { LoanSummary } from "@/components/debts/types";

const summary = vi.hoisted(() => {
  const state: { current: unknown } = { current: undefined };
  return state;
});

vi.mock("@/lib/trpc", () => ({
  trpc: {
    mortgage: {
      computeActiveSummary: {
        useQuery: () => ({ data: summary.current }),
      },
    },
  },
}));

vi.mock("@/components/debts/retirement-payoff-note", () => ({
  RetirementPayoffNote: () => null,
}));

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: () => null,
}));

const loan: LoanSummary = {
  loanId: 1,
  name: "Primary Mortgage",
  originalBalance: 400000,
  monthlyPI: 1800,
  currentBalance: 300000,
  monthlyPI: 1800,
  remainingMonths: 300,
  totalInterestLife: 250000,
  totalInterestPaid: 50000,
  totalInterestSaved: 0,
  monthsAheadOfSchedule: 0,
  payoffDate: "2050-01-01",
  owedFrom: "2025-03-01",
  payoffPercent: 0.25,
  amortizationSchedule: [],
};

/** The same loan once its Paid Off Date is reached (`payoff`). */
const paidOff: LoanSummary = {
  ...loan,
  currentBalance: 0,
  payoffPercent: 1,
  paidOffDate: "2026-03-01",
};

describe("ActiveLoanCard", () => {
  it("shows the months left on a loan still owed", () => {
    render(
      <ActiveLoanCard
        loan={loan}
        showSchedule={false}
        onToggleSchedule={() => {}}
      />,
    );
    expect(screen.getByText("300 months")).toBeInTheDocument();
  });

  it("shows a loan past its Paid Off Date as paid off then, with no months left", () => {
    render(
      <ActiveLoanCard
        loan={paidOff}
        showSchedule={false}
        onToggleSchedule={() => {}}
      />,
    );
    expect(screen.queryByText("300 months")).toBeNull();
    expect(screen.getByText("Remaining").nextElementSibling).toHaveTextContent(
      "Paid off",
    );
    expect(screen.getByText("Paid Off").nextElementSibling).toHaveTextContent(
      "Mar 2026",
    );
  });
});

describe("RefinanceImpact", () => {
  const show = (active: LoanSummary) =>
    render(
      <RefinanceImpact
        historicalLoans={[{ ...loan, loanId: 0, name: "First Mortgage" }]}
        activeLoans={[active]}
        loanHistory={[
          {
            loanId: 0,
            name: "First Mortgage",
            isActive: false,
            interestRate: 0.05,
            refinancedInto: "Primary Mortgage",
          },
          {
            loanId: 1,
            name: "Primary Mortgage",
            isActive: true,
            interestRate: 0.04,
          },
        ]}
        totalMonthsSaved={0}
        monthsSavedByRefi={0}
        monthsSavedByExtras={0}
      />,
    );

  it("names the refinancing loan Active while it is owed", () => {
    show(loan);
    expect(screen.getByText("Active")).toBeInTheDocument();
  });

  it("names it Paid off once its Paid Off Date is reached", () => {
    show(paidOff);
    expect(screen.queryByText("Active")).toBeNull();
    expect(screen.getByText("Paid off")).toBeInTheDocument();
  });
});

describe("MortgagePayoff", () => {
  it("shows the bar for a loan still owed", () => {
    summary.current = { activeLoanId: 1, result: { loans: [loan] } };
    render(<MortgagePayoff />);
    expect(screen.getByText(/25% paid/)).toBeInTheDocument();
  });

  it("shows nothing for a loan past its Paid Off Date", () => {
    summary.current = { activeLoanId: 1, result: { loans: [paidOff] } };
    const { container } = render(<MortgagePayoff />);
    expect(container).toBeEmptyDOMElement();
  });
});
