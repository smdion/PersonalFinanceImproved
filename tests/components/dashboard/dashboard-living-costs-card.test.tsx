import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import {
  holdMutation,
  queryRefetch,
  resetTrpcMock,
  setQuery,
  setQueryState,
  type MockOutput,
} from "../trpc-mock";

// Direct math-verification test for
// src/components/dashboard/living-costs-card.tsx — until now this card
// had zero direct coverage (only tests/config/living-costs.test.ts, which
// just checks the Ramsey range/mapping config, not the card's percentage
// arithmetic). Every dollar figure below is hand-picked so the expected
// percentages can be computed by hand and cross-checked against what
// actually renders, in both the Net and Gross toggle states.
//
// Mocked at the trpc + primitive-hook layer (usePersistedSetting,
// useScenario) rather than mocking the card's own
// higher-level hooks (useEffectiveSalaryProfileId, useBudgetProfilesList,
// etc.) — those are thin, real, pure derivations over the same primitives,
// so letting them run for real is both less brittle and exercises the actual
// resolution chain the app uses.

vi.mock("@/lib/context/scenario-context", () => ({
  useScenario: () => ({ activeScenario: null }),
}));
vi.mock("@/lib/hooks/use-persisted-setting", () => ({
  usePersistedSetting: (_key: string, defaultValue: unknown) => [
    defaultValue,
    vi.fn(),
  ],
}));
// HelpTip needs a Radix TooltipProvider ancestor this card doesn't supply on
// its own (normally comes from a layout higher up) — same pattern as
// coast-fire-card.test.tsx.
vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

const budgetQuery = {
  isLoading: false,
  data: {
    result: {
      categories: [
        { name: "Housing", total: 1000 },
        { name: "Food", total: 400 },
      ],
    },
    columnMonths: null,
    allColumnResults: null,
    rawItems: [],
  },
};

// One person, monthly pay (periodsPerYear: 12) for simple arithmetic.
// netPay 4000/mo -> netIncome 48000/yr. salary (gross) 60000/yr, no bonus
// (householdIncome is the router's rollup the card reads).
// One raw paycheck deduction (health insurance) at $100/period -> $1200/yr,
// only ever subtracted in Gross mode (Net mode's netPay already nets it out).
const paycheckQuery = {
  isLoading: false,
  data: {
    people: [
      {
        person: { id: 5 },
        salary: 60000,
        paycheck: { netPay: 4000, periodsPerYear: 12 },
        rawDeductions: [{ amountPerPeriod: "100" }],
      },
    ],
    householdIncome: { gross: 60000, netRegular: 48000, netBonus: 0 },
    householdTax: { totalTax: 12000 },
  } as Record<string, unknown>,
};

// Retirement: one IRA (non-payroll, $2000/yr) + one 401k (payroll-deducted,
// $5000/yr). Net mode should only ever see the IRA's $2000 (money that came
// out of take-home pay); Gross mode sees the full $7000.
const contribQuery = {
  isLoading: false,
  data: {
    people: [
      {
        accountTypes: [
          { parentCategory: "Retirement", nonPayrollContrib: 2000 },
          { parentCategory: "Retirement", nonPayrollContrib: 0 },
        ],
        totals: {
          views: {
            projected: {
              retirementWithoutMatch: 7000,
              portfolioWithoutMatch: 0,
            },
          },
        },
      },
    ],
    jointAccountTypes: [],
  },
};

const savingsQuery = {
  isLoading: false,
  data: { savings: { goals: [{ monthlyAllocation: 200 }] } },
};

const extraPaycheckQuery = { isLoading: false, data: [] };

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../trpc-mock")).trpc,
}));

// Registered by reference: a test that edits a fixture's data in place
// changes what the query answers, as before.
beforeEach(() => {
  resetTrpcMock();
  setQuery("settings.appSettings.list", []);
  setQuery("salaryProfile.list", []);
  setQuery("contributionProfile.list", []);
  holdMutation("salaryProfile.setActive");
  holdMutation("contributionProfile.setActive");
  setQuery("budget.computeActiveSummary", budgetQuery.data);
  setQuery("budget.listProfileChoices", []);
  setQuery("budget.listApiActuals", undefined);
  // The fixture is a loose record the tests edit in place.
  setQuery(
    "paycheck.computeSummary",
    paycheckQuery.data as MockOutput<"paycheck.computeSummary">,
  );
  setQuery("contribution.computeSummary", contribQuery.data);
  setQuery("savings.computeSummary", savingsQuery.data);
  setQuery("savings.extraPaycheckRouting.list", extraPaycheckQuery.data);
});

import { LivingCostsCard } from "@/components/dashboard/living-costs-card";

describe("LivingCostsCard load", () => {
  it("a failed query says so with Retry, never the no-budget hint", () => {
    setQuery("budget.computeActiveSummary", undefined);
    setQueryState("budget.computeActiveSummary", { error: new Error("x") });
    render(<LivingCostsCard />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load Living Costs. Try again.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(queryRefetch("budget.computeActiveSummary")).toHaveBeenCalled();
    expect(screen.queryByText(/Create a budget profile/)).toBeNull();
  });
});

describe("LivingCostsCard math", () => {
  it("Net mode: Housing/Food at Ramsey's low edge, Retirement/Savings/Unallocated correct", () => {
    render(<LivingCostsCard />);

    // Housing: $12,000/yr / $48,000 net = 25.00% — exactly Ramsey's low edge,
    // so "on-target" (25%/25%-35%).
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("/ 25%-35%")).toBeInTheDocument();
    // Food: $4,800/yr / $48,000 = 10.00% — exactly Ramsey's low edge.
    expect(screen.getByText("10%")).toBeInTheDocument();
    expect(screen.getByText("/ 10%-15%")).toBeInTheDocument();
    // Both land in-range (not below), so 2/2.
    expect(screen.getByText(/2 of 2 at or under range/)).toBeInTheDocument();

    // Retirement (Net): only the $2,000 non-payroll IRA counts, not the
    // $5,000 payroll-deducted 401k -> 2000/48000 = 4.17% -> rounds to 4%.
    expect(screen.getByText("Retirement")).toBeInTheDocument();
    expect(screen.getByText("4%")).toBeInTheDocument();
    expect(screen.getByText("($2,000.00)")).toBeInTheDocument();

    // Savings: 2400/48000 = 5%.
    expect(screen.getByText("5%")).toBeInTheDocument();
    expect(screen.getByText("($2,400.00)")).toBeInTheDocument();

    // Unallocated: 48000 - 2000(retirement) - 2400(savings) - 16800(budget)
    // = 26,800 -> 26800/48000 = 55.83% -> rounds to 56%.
    expect(screen.getByText("56%")).toBeInTheDocument();
    expect(screen.getByText("($26,800.00)")).toBeInTheDocument();

    // No Taxes or Other Paycheck Deductions row in Net mode.
    expect(screen.queryByText("Taxes")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Other Paycheck Deductions"),
    ).not.toBeInTheDocument();

    // Sanity-check total: every row's exact fraction (not the rounded
    // per-row display) sums to precisely 100% of net.
    expect(screen.getByText("Total: 100% of net")).toBeInTheDocument();
  });

  it("Gross mode: Taxes/Other Paycheck Deductions appear, Retirement counts the full payroll amount", () => {
    render(<LivingCostsCard />);
    fireEvent.click(screen.getByText(/Gross \(/));

    // Housing: 12000/60000 = 20% — below Ramsey's 25% floor. Taxes (below)
    // is also exactly 20%, so two "20%" row labels are expected here — plus
    // the shared bar scale's 20% tick.
    expect(screen.getAllByText("20%")).toHaveLength(3);
    // Food: 4800/60000 = 8% — below Ramsey's 10% floor.
    expect(screen.getByText("8%")).toBeInTheDocument();
    // Both below range still count as "at or under range" (this card only flags
    // "above" a Ramsey ceiling as a problem), so 2/2.
    expect(screen.getByText(/2 of 2 at or under range/)).toBeInTheDocument();

    // Taxes: 12000/60000 = 20%.
    expect(screen.getByText("Taxes")).toBeInTheDocument();
    expect(screen.getByText("($12,000.00)")).toBeInTheDocument();

    // Other Paycheck Deductions: 1200/60000 = 2% — the row this session's
    // fix added; would have been silently missing before.
    expect(screen.getByText("Other Paycheck Deductions")).toBeInTheDocument();
    expect(screen.getByText("($1,200.00)")).toBeInTheDocument();

    // Retirement (Gross): full $7,000 (IRA + 401k) -> 7000/60000 = 11.67%
    // -> rounds to 12%.
    expect(screen.getByText("12%")).toBeInTheDocument();
    expect(screen.getByText("($7,000.00)")).toBeInTheDocument();

    // Unallocated: 60000 - 12000(tax) - 1200(otherDed) - 7000(retirement)
    // - 2400(savings) - 16800(budget) = 20,600 -> 20600/60000 = 34.33%
    // -> rounds to 34%.
    expect(screen.getByText("34%")).toBeInTheDocument();
    expect(screen.getByText("($20,600.00)")).toBeInTheDocument();

    // Gross and Net waterfalls reconcile to the same total once Taxes and
    // Other Paycheck Deductions are both accounted for.
    expect(screen.getByText("Total: 100% of gross")).toBeInTheDocument();
  });

  it("a bonus set to extra spending gets its own bar and leaves Unallocated", () => {
    const original = paycheckQuery.data.householdIncome;
    paycheckQuery.data.householdIncome = {
      gross: 72000,
      netRegular: 48000,
      netBonus: 7200,
    };
    // Where the bonus goes comes from the job's Salary Profile entry.
    const people = paycheckQuery.data.people as {
      earnings?: { netBonus: number };
      bonusDestination?: "budget" | "spending";
    }[];
    people[0]!.earnings = { netBonus: 7200 };
    people[0]!.bonusDestination = "spending";
    try {
      render(<LivingCostsCard />);
      expect(screen.getByText("Bonus (extra spending)")).toBeInTheDocument();
      expect(screen.getByText("($7,200.00)")).toBeInTheDocument();
      // Net 55,200 − 2,000 retirement − 2,400 savings − 7,200 bonus − 16,800 budget
      expect(screen.getByText("($26,800.00)")).toBeInTheDocument();
    } finally {
      paycheckQuery.data.householdIncome = original;
      delete people[0]!.earnings;
      delete people[0]!.bonusDestination;
    }
  });

  it("names a job whose Savings routing has no saved base pay, never adding it as $0", () => {
    setQuery("savings.extraPaycheckRouting.list", [
      {
        id: 7,
        personId: 1,
        personName: "Alex",
        employerName: "Example Works",
        payPeriod: "biweekly",
        anchorPayDate: "2024-01-05",
        extraPaycheckRouting: {
          rules: [
            { from: "2024-01", to: null, splits: [{ goalId: 1, pct: 100 }] },
          ],
        },
      },
    ] as MockOutput<"savings.extraPaycheckRouting.list">);
    render(<LivingCostsCard />);
    expect(
      screen.getByText(/Extra Paycheck leaves out Example Works: no base pay/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Extra Paycheck")).not.toBeInTheDocument();
  });

  it("income includes the bonus (household annual income), in both modes", () => {
    const original = paycheckQuery.data.householdIncome;
    paycheckQuery.data.householdIncome = {
      gross: 72000,
      netRegular: 48000,
      netBonus: 7200,
    };
    try {
      render(<LivingCostsCard />);
      // Housing: 12000 / (48000 + 7200) net = 21.7% -> 22%.
      expect(screen.getByText("22%")).toBeInTheDocument();
      fireEvent.click(screen.getByText(/Gross \(\$72,000\.00\)/));
      // Housing and Taxes: 12000 / 72000 gross = 16.7% -> 17% each.
      expect(screen.getAllByText("17%")).toHaveLength(2);
    } finally {
      paycheckQuery.data.householdIncome = original;
    }
  });
});
