/**
 * Smoke test before the split of tax-buckets/tax-buckets-content.tsx (RULES
 * § Refactoring: smoke tests before any split; target-architecture § 8.7).
 * A dated temporary net: the split that replaces the file replaces this
 * test.
 *
 * `taxBuckets.computeBreakdown`'s answer is built the way the router builds
 * it, from the same pure functions (computeTaxBucketBreakdown,
 * computeTaxBucketAnalysis) over an invented snapshot: Ann (50) holds a
 * Traditional 401k and a Roth IRA, Bo a brokerage account. "At Retirement"
 * reads computeTaxBucketProjection over a real engine run of the same
 * household (projection-household.ts), as the server returns it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserProvider } from "@/lib/context/user-context";
import { calculateProjection } from "@/lib/pure/engine";
import { computeTaxBucketBreakdown } from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import { computeTaxBucketAnalysis } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import { computeTaxBucketProjection } from "@/lib/pure/accounts/tax-buckets/tax-bucket-projection";
import { formatCurrency } from "@/lib/utils/format";
import { sumBy } from "@/lib/utils/math";
import { annAndBo, engineDataFor } from "./projection-household";
import { resetTrpcMock, setQuery, type MockOutput } from "./trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

import { TaxBucketsContent } from "@/app/(dashboard)/tax-buckets/tax-buckets-content";
import { hasEditableRothBasis } from "@/app/(dashboard)/tax-buckets/roth-basis-editable";

const people = [
  { id: 1, name: "Ann", birthYear: 1976 },
  { id: 2, name: "Bo", birthYear: 1976 },
];
const perfAccounts = [
  { id: 71, accountType: "401k" as const, ownerPersonId: 1, label: "Ann 401k" },
  {
    id: 72,
    accountType: "ira" as const,
    ownerPersonId: 1,
    label: "Ann Roth IRA",
  },
  {
    id: 73,
    accountType: "brokerage" as const,
    ownerPersonId: 2,
    label: "Bo Brokerage",
  },
];
const snapshotRow = (
  perfId: number,
  taxType: string,
  amount: number,
  parentCategory: string,
) => {
  const p = perfAccounts.find((a) => a.id === perfId)!;
  return {
    // A row's id is its own (`portfolio_accounts.id`), never its account's.
    portfolioAccountId: perfId + 900,
    institution: "Fidelity",
    taxType,
    accountType: p.accountType,
    subType: null,
    label: null,
    parentCategory,
    amount,
    ownerPersonId: p.ownerPersonId,
    performanceAccountId: perfId,
    displayName: p.label,
    accountLabel: p.label,
  };
};

function breakdownAnswer() {
  const breakdown = computeTaxBucketBreakdown(
    {
      accounts: [
        snapshotRow(71, "preTax", 300000, "Retirement"),
        snapshotRow(72, "taxFree", 150000, "Retirement"),
        snapshotRow(73, "afterTax", 250000, "Retirement"),
      ],
    },
    people,
    perfAccounts.map((p) => ({
      id: p.id,
      isActive: true,
      accountType: p.accountType,
      costBasis: p.id === 73 ? "200000" : null,
    })),
  );
  const accounts = computeTaxBucketAnalysis({
    breakdown,
    performanceAccounts: perfAccounts.map((p) => ({
      id: p.id,
      accountType: p.accountType,
      ownerPersonId: p.ownerPersonId,
      isActive: true,
      separationDate: null,
      accountLabel: p.label,
      displayName: p.label,
      institution: "Fidelity",
    })),
    jobLinks: [],
    rothBasisRows: [],
    people,
    currentDate: new Date("2026-06-15"),
  });
  return {
    portfolioByTaxType: breakdown.portfolioByTaxType,
    accounts,
    unknownTypeNotes: [],
    ownerNotes: [],
    basisNotes: [],
    people,
  };
}

const engineData = engineDataFor(calculateProjection(annAndBo()));

beforeEach(() => {
  resetTrpcMock();
  localStorage.clear();
  // The pure functions' types are wider than the procedure's output
  // (rothBasisMeta.updatedAt may be a Date before serialization).
  setQuery(
    "taxBuckets.computeBreakdown",
    breakdownAnswer() as MockOutput<"taxBuckets.computeBreakdown">,
  );
  // The server's composition (routers/tax-buckets-at-retirement.test.ts).
  setQuery("projection.computeTaxBucketsAtRetirement", {
    projection: projectedAnswer(),
    annualInflation: engineData.settings.annualInflation,
  } as MockOutput<"projection.computeTaxBucketsAtRetirement">);
});

/** The At Retirement view of the same household at its transition year. */
const projectedAnswer = () =>
  computeTaxBucketProjection({
    nowEntries: breakdownAnswer().accounts,
    projectionByYear: engineData.result.projectionByYear,
    people,
  });

const renderPage = () =>
  render(
    <UserProvider user={{ name: "Ann", role: "admin", permissions: [] }}>
      <TooltipProvider>
        <TaxBucketsContent />
      </TooltipProvider>
    </UserProvider>,
  );

describe("TaxBucketsContent smoke", () => {
  it("Now: the household total and one card per bucket held", () => {
    renderPage();
    expect(document.body).toHaveTextContent(formatCurrency(700000));
    for (const [label, amount] of [
      ["Traditional", 300000],
      ["Roth IRA", 150000],
      ["Brokerage", 250000],
    ] as const) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(document.body).toHaveTextContent(formatCurrency(amount));
    }
    expect(screen.getByText("Ann 401k")).toBeInTheDocument();
    expect(screen.getByText("Bo Brokerage")).toBeInTheDocument();
  });

  it("At Retirement switches to the projected figures and back", () => {
    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: "At Retirement" }));
    // The projected figures at the household's transition year, never
    // today's.
    const projected = projectedAnswer();
    expect(projected.transitionYear).not.toBeNull();
    expect(document.body).toHaveTextContent(String(projected.transitionYear));
    expect(document.body).toHaveTextContent(
      formatCurrency(sumBy(projected.entries, (e) => e.balance)),
    );
    expect(document.body).not.toHaveTextContent(formatCurrency(700000));
    fireEvent.click(screen.getByRole("tab", { name: "Now" }));
    expect(document.body).toHaveTextContent(formatCurrency(700000));
  });

  it("At Retirement's Today's $ starts at the projection's as-of year, not the clock's", () => {
    // A snapshot from last year: the engine's year 0 is that year.
    const asOfYear = new Date().getFullYear() - 1;
    const projected = projectedAnswer();
    setQuery("projection.computeTaxBucketsAtRetirement", {
      projection: projected,
      annualInflation: "0.03",
      asOfYear,
    } as MockOutput<"projection.computeTaxBucketsAtRetirement">);
    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: "At Retirement" }));
    const nominal = sumBy(projected.entries, (e) => e.balance);
    const years = projected.transitionYear! - asOfYear;
    expect(document.body).toHaveTextContent(
      formatCurrency(nominal / Math.pow(1.03, years)),
    );
  });

  it("Now: money with no owner among the people is called out beside the split", () => {
    const answer = breakdownAnswer();
    setQuery("taxBuckets.computeBreakdown", {
      ...answer,
      accounts: answer.accounts.map((a) =>
        a.displayName === "Ann 401k"
          ? { ...a, ownerPersonId: 99, slices: [], ruleOf55: null }
          : a,
      ),
    } as MockOutput<"taxBuckets.computeBreakdown">);
    renderPage();
    expect(document.body).toHaveTextContent(
      `${formatCurrency(300000)} in accounts with no single owner among the household's people, not included in this split`,
    );
  });

  it("Now: no basis editor for an account whose owner isn't among the people", () => {
    const answer = breakdownAnswer();
    const gone = (a: (typeof answer.accounts)[number]) =>
      a.displayName === "Ann Roth IRA"
        ? { ...a, ownerPersonId: 99, ownerName: null }
        : a;
    expect(answer.accounts.filter(hasEditableRothBasis)).toHaveLength(1);
    expect(answer.accounts.map(gone).filter(hasEditableRothBasis)).toEqual([]);
    setQuery("taxBuckets.computeBreakdown", {
      ...answer,
      accounts: answer.accounts.map(gone),
    } as MockOutput<"taxBuckets.computeBreakdown">);
    renderPage();
    expect(screen.queryByText("Edit basis")).toBeNull();
  });

  it("At Retirement says so when retirement starts this year", () => {
    setQuery("projection.computeTaxBucketsAtRetirement", {
      projection: { ...projectedAnswer(), retirementStartsThisYear: true },
      annualInflation: engineData.settings.annualInflation,
    } as MockOutput<"projection.computeTaxBucketsAtRetirement">);
    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: "At Retirement" }));
    expect(document.body).toHaveTextContent("Retirement starts this year");
  });
});
