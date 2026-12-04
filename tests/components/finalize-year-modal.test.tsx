/**
 * Smoke test for the Finalize-year dialog (v0.10.4 commit 5b, before 7
 * moves it onto Modal): each category's figures render in display order,
 * open checks are listed before locking, and an edited figure reaches
 * onConfirm, the input the page sends to performance.finalizeYear.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  finalizableRows,
  FinalizeYearModal,
} from "@/components/performance/finalize-year-modal";
import {
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
  UNCOUNTED_ROW_HELP,
  UNCOUNTED_ROW_LABEL,
} from "@/lib/config/display-labels";
import type {
  AccountRow,
  CategoryAnnualRow,
  RetirementAnnualRow,
} from "@/components/performance/types";

function annual(
  id: number,
  category: CategoryAnnualRow["category"],
  beginning: number,
  ending: number,
): CategoryAnnualRow {
  return {
    id,
    year: 2026,
    category,
    beginningBalance: beginning,
    totalContributions: 12000,
    yearlyGainLoss: ending - beginning - 12000,
    endingBalance: ending,
    annualReturnPct: 0.08,
    employerContributions: 3000,
    distributions: 0,
    fees: 25,
    rollovers: 0,
    lifetimeGains: 40000,
    lifetimeContributions: 90000,
    lifetimeMatch: 15000,
    isCurrentYear: true,
    isFinalized: false,
    uncountedByAccounts: false,
  };
}

// The page passes them unordered; the dialog shows its display order.
const rows = [
  annual(2, "HSA", 9000, 12500),
  annual(1, "401k/IRA", 150000, 178000),
];

const flagged: AccountRow = {
  id: 5,
  institution: "Example Funds",
  accountLabel: "Jordan 401k (Example Funds)",
  ownerName: "Jordan",
  ownerPersonId: 1,
  ownershipType: "individual",
  beginningBalance: 150000,
  totalContributions: 12000,
  yearlyGainLoss: 16000,
  endingBalance: 178050,
  annualReturnPct: 0.1,
  employerContributions: 3000,
  fees: 25,
  distributions: 0,
  rollovers: 0,
  parentCategory: "Retirement",
  accountType: "401k",
  subType: null,
  isActive: true,
  performanceAccountId: 3,
  displayOrder: 1,
  year: 2026,
  contributionBasis: null,
  conversionBasis: null,
  latestConversionYear: null,
  checks: [{ kind: "unbalanced", amount: 50, accepted: false }],
  estimatedFields: [],
};

describe("FinalizeYearModal", () => {
  it("shows each category's figures and the checks still open", () => {
    render(
      <FinalizeYearModal
        year={2026}
        rows={rows}
        accounts={[flagged]}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        isPending={false}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Finalize 2026" });
    const headers = within(dialog)
      .getAllByRole("columnheader")
      .map((th) => th.textContent);
    expect(headers).toEqual(["Field", "401k/IRA", "HSA"]);
    expect(within(dialog).getByText("$178,000.00")).toBeTruthy();
    expect(dialog).toHaveTextContent("Before you lock 2026");
    expect(dialog).toHaveTextContent("Doesn't add up by $50.00");
    expect(
      within(dialog).getByRole("button", { name: "Finalize 2026 anyway" }),
    ).toBeTruthy();
  });

  it("names a category whose money no account counts, before it is locked in", () => {
    render(
      <FinalizeYearModal
        year={2026}
        rows={[rows[0]!, { ...rows[1]!, uncountedByAccounts: true }]}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        isPending={false}
      />,
    );
    const header = screen.getByRole("columnheader", { name: /^401k\/IRA/ });
    expect(within(header).getByText(UNCOUNTED_ROW_LABEL)).toHaveAttribute(
      "title",
      UNCOUNTED_ROW_HELP,
    );
    expect(screen.getAllByText(UNCOUNTED_ROW_LABEL)).toHaveLength(1);
  });

  it("confirms with an edited figure", () => {
    const onConfirm = vi.fn();
    render(
      <FinalizeYearModal
        year={2026}
        rows={rows}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        isPending={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "$12,500.00" }));
    const input = screen.getByDisplayValue("12500.00");
    fireEvent.change(input, { target: { value: "12750.5" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Finalize 2026" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const [overrides] = onConfirm.mock.calls[0] as [
      { category: string; endingBalance: string; beginningBalance: string }[],
    ];
    expect(overrides.map((o) => o.category)).toEqual(["401k/IRA", "HSA"]);
    expect(overrides[1]).toEqual(
      expect.objectContaining({
        category: "HSA",
        beginningBalance: "9000.00",
        endingBalance: "12750.5",
      }),
    );
    expect(overrides[0]).toEqual(
      expect.objectContaining({ endingBalance: "178000.00" }),
    );
  });
});

describe("finalizableRows", () => {
  it("takes the year's account-type rows: no Portfolio, no Retirement rollup, no other year", () => {
    const retirement: RetirementAnnualRow = {
      ...annual(4, "401k/IRA", 0, 0),
      category: PERF_CATEGORY_RETIREMENT,
      lifetimeGains: null,
      lifetimeContributions: null,
      lifetimeMatch: null,
    };
    const lastYear = { ...annual(5, "HSA", 0, 0), year: 2025 };
    const all = [
      ...rows,
      annual(3, PERF_CATEGORY_PORTFOLIO, 0, 0),
      retirement,
      lastYear,
    ];
    expect(finalizableRows(all, 2026).map((r) => r.id)).toEqual([2, 1]);
  });
});
