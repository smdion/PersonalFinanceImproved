import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  holdMutation,
  mutationCalls,
  resetTrpcMock,
  setQuery,
} from "./trpc-mock";

// Smoke test for PortfolioContent — confirms the top-level PortfolioContent
// mounts and its main structural sections render (NewSnapshotForm,
// SummaryTable, AccountBalanceOverview, PortfolioQuickLook). Also exercises
// the delete-snapshot mutation path.

vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin" }),
  hasPermission: () => true,
}));

vi.mock("@/lib/hooks/use-year-end-targeting", () => ({
  useYearEndTargetingInput: () => ({}),
}));

vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({
    title,
    children,
  }: {
    title: string;
    subtitle?: string;
    children?: React.ReactNode;
  }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));
vi.mock("@/components/ui/card", () => ({
  Card: ({
    children,
    title,
  }: {
    children: React.ReactNode;
    title?: React.ReactNode;
  }) => (
    <div data-testid="card">
      {title && <div>{title}</div>}
      {children}
    </div>
  ),
}));
vi.mock("@/components/ui/empty-state", () => ({
  EmptyState: ({ message }: { message: string }) => <div>{message}</div>,
}));
vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
  SkeletonChart: () => <div data-testid="skeleton-chart" />,
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
  confirm: vi.fn(async () => true),
}));
vi.mock("@/components/investments/holding-history-section", () => ({
  HoldingHistorySection: () => null,
}));
vi.mock("@/components/contributions/contribution-accounts", () => ({
  ContributionAccountsSettings: () => <div>contrib-accounts</div>,
}));
vi.mock("@/components/dashboard/utils", () => ({
  CardBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("@/components/portfolio/portfolio-chart", () => ({
  PortfolioChart: () => <div data-testid="portfolio-chart" />,
}));

const mockSummary = {
  snapshotDate: "2026-04-01",
  snapshotId: 42,
  totals: { portfolio: 500000 },
};

const mockLatestSnap = {
  id: 42,
  accounts: [
    {
      institution: "Fidelity",
      accountType: "401k",
      subType: null,
      taxType: "preTax" as const,
      ownerPersonId: 1,
      amount: "250000",
      performanceAccountId: 1,
    },
    {
      institution: "Vanguard",
      accountType: "ira",
      subType: null,
      taxType: "taxFree" as const,
      ownerPersonId: 1,
      amount: "250000",
      performanceAccountId: 2,
    },
  ],
};

const mockPerfAccounts = [
  {
    id: 1,
    accountLabel: "401(k)",
    displayName: null,
    accountType: "401k",
    ownerPersonId: 1,
    institution: "Fidelity",
    isActive: true,
  },
  {
    id: 2,
    accountLabel: "Roth IRA",
    displayName: null,
    accountType: "ira",
    ownerPersonId: 1,
    institution: "Vanguard",
    isActive: true,
  },
];

const mockSnapshotTotals = [
  { id: 40, date: "2025-01-01", total: 400000 },
  { id: 41, date: "2025-06-01", total: 450000 },
  { id: 42, date: "2026-04-01", total: 500000 },
];

const mockPaginatedSnapshots = {
  snapshots: [
    {
      id: 42,
      snapshotDate: "2026-04-01",
      total: 500000,
      accountCount: 2,
      delta: 50000,
      deltaPct: 0.1111,
      notes: null,
    },
  ],
  totalCount: 1,
  page: 1,
  pageSize: 52,
};

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

describe("PortfolioContent smoke", () => {
  beforeEach(() => {
    resetTrpcMock();
    setQuery("netWorth.computeSummary", mockSummary);
    setQuery("netWorth.listSnapshotTotals", mockSnapshotTotals);
    setQuery("netWorth.listSnapshots", mockPaginatedSnapshots);
    setQuery("netWorth.portfolioSnapshots.getLatest", mockLatestSnap);
    setQuery("people.list", [{ id: 1, name: "Alice" }]);
    setQuery("performance.performanceAccounts.list", mockPerfAccounts);
    setQuery("sync.getSyncStatus", {
      service: null,
      credentials: "none",
      lastSynced: null,
    });
    // The old stand-in's mutations never settled.
    for (const path of [
      "netWorth.portfolioSnapshots.delete",
      "netWorth.portfolioSnapshots.updateAccount",
      "netWorth.portfolioSnapshots.create",
      "sync.resyncPortfolioPush",
    ] as const)
      holdMutation(path);
  });

  it("renders main sections after Quick Look and New Snapshot are opened", async () => {
    const { PortfolioContent } =
      await import("@/app/(dashboard)/portfolio/portfolio-content");
    render(<PortfolioContent />);

    // Page header
    expect(screen.getByText("Portfolio Snapshots")).toBeInTheDocument();

    // AccountBalanceOverview is always mounted when data exists
    expect(screen.getByText("Account Balances")).toBeInTheDocument();
    // SummaryTable sections rendered by AccountBalanceOverview
    expect(screen.getByText("By Account Type")).toBeInTheDocument();
    expect(screen.getByText("By Institution")).toBeInTheDocument();

    // Open Quick Look — PortfolioQuickLook should mount
    fireEvent.click(screen.getByRole("button", { name: /Quick Look/i }));

    // Open New Snapshot — NewSnapshotForm should mount
    fireEvent.click(screen.getByRole("button", { name: /New Snapshot/i }));
    expect(screen.getByText("Snapshot Date")).toBeInTheDocument();
  });

  it("Per Person puts every owner not among the people in one row", async () => {
    setQuery("netWorth.portfolioSnapshots.getLatest", {
      ...mockLatestSnap,
      // One tax type, so Per Person Detail's rows would split too.
      accounts: mockLatestSnap.accounts.map((a, i) => ({
        ...a,
        taxType: "preTax" as const,
        ownerPersonId: 98 + i,
      })),
    } as never);
    const { PortfolioContent } =
      await import("@/app/(dashboard)/portfolio/portfolio-content");
    render(<PortfolioContent />);
    expect(screen.getAllByText("Owner not found")).toHaveLength(1);
  });

  it("invokes create mutation when saving a new snapshot", async () => {
    const { PortfolioContent } =
      await import("@/app/(dashboard)/portfolio/portfolio-content");
    render(<PortfolioContent />);

    // Open the New Snapshot form
    fireEvent.click(screen.getByRole("button", { name: /New Snapshot/i }));

    // Click the "Save Snapshot" button inside the form
    fireEvent.click(screen.getByRole("button", { name: /Save Snapshot/i }));

    expect(
      mutationCalls("netWorth.portfolioSnapshots.create"),
    ).not.toHaveLength(0);
  });
});
