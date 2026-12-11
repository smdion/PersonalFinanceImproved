import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { skipToken } from "@tanstack/react-query";
import {
  holdMutation,
  mutationCalls,
  queryCalls,
  resetTrpcMock,
  setQuery,
} from "./trpc-mock";

// Smoke test for the Tools (Relocation Analysis) page. Asserts the main
// relocation form fields render, the projection comparison table header
// renders, and the year-adjustments panel header renders. Exercises the
// save-scenario mutation path.

vi.mock("@/lib/hooks/use-debounced-value", () => ({
  useDebouncedValue: <T,>(v: T) => v,
}));

vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin" }),
  isAdmin: () => true,
}));

vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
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
vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
  SkeletonChart: () => <div data-testid="skeleton-chart" />,
}));
vi.mock("@/components/ui/toggle", () => ({
  Toggle: ({ label }: { label: string }) => <label>{label}</label>,
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

// columnTotals isn't in budget.listProfileChoices' output: kept as the test had it.
const budgetProfiles = [
  {
    id: 1,
    name: "Default",
    isActive: true,
    columnLabels: ["Base"],
    columnTotals: [4000],
  },
];

const pickerProfiles = [
  {
    id: 1,
    name: "Default",
    isActive: true,
    columnLabels: ["Base"],
    columnTotals: [4000],
    columnMonths: null,
    weightedAnnualTotal: null,
  },
];

const mockRelocData = {
  budgetInfo: {
    currentProfiles: pickerProfiles,
    relocationProfiles: pickerProfiles,
  },
  result: {
    monthlyExpenseDelta: 500,
    percentExpenseIncrease: 12,
    additionalNestEggNeeded: 150000,
    currentFiTarget: 1000000,
    relocationFiTarget: 1150000,
    savingsRateDrop: 0.02,
    currentSavingsRate: 0.25,
    relocationSavingsRate: 0.23,
    fiAgeDelay: 2,
    currentFiAge: 55,
    relocationFiAge: 57,
    earliestRelocateAge: 45,
    recommendedPortfolioToRelocate: 800000,
    warnings: [],
    reasons: [],
    totalLargePurchasePortfolioHit: 0,
    steadyStateMonthlyFromPurchases: 0,
    projectionByYear: [
      {
        year: 2026,
        age: 40,
        currentContribution: 20000,
        currentBalance: 500000,
        relocationContribution: 20000,
        relocationBalance: 500000,
        delta: 0,
        relocationExpenses: 54000,
        hasAdjustment: false,
        largePurchaseImpact: 0,
      },
    ],
  },
  // Undefined, not null: the procedure's output has no null here (the card
  // shows the contribution line only when there is one, either way).
  currentContribProfile: undefined,
  relocationContribProfile: undefined,
};

// useBudgetProfilesList reads the active Plan's pins from scenario context.
vi.mock("@/lib/context/scenario-context", () => ({
  useScenario: () => ({
    activeScenario: null,
    isInScenario: false,
    getOverride: () => undefined,
  }),
}));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

describe("ToolsPage smoke", () => {
  beforeEach(() => {
    resetTrpcMock();
    // useBudgetProfilesList -> usePersistedSetting reads this.
    setQuery("settings.appSettings.list", []);
    setQuery("budget.listProfileChoices", budgetProfiles);
    setQuery("contributionProfile.list", []);
    setQuery("salaryProfile.list", []);
    setQuery("people.list", [
      { id: 1, name: "Alice", dateOfBirth: "1990-06-01", isPrimaryUser: true },
    ]);
    setQuery("projection.relocationScenarios.list", []);
    setQuery("projection.computeRelocationFiProjection", {
      currentBalanceAtRetirement: 1500000,
      relocationBalanceAtRetirement: 1200000,
      relocationFiTarget: 1150000,
      isViableNow: false,
      earliestRelocateAge: 50,
      earliestRelocateYear: 2036,
      recommendedPortfolioToRelocate: 900000,
      projectionRows: [],
      blendedRows: null,
      blendedBalanceAtRetirement: null,
      inflationRate: 0.035,
      baseYear: 2026,
    });
    setQuery("projection.computeRelocationAnalysis", mockRelocData);
    // No write settles: the test reads that the save was sent.
    for (const path of [
      "settings.appSettings.upsert",
      "contributionProfile.setActive",
      "salaryProfile.setActive",
      "projection.relocationScenarios.save",
      "projection.relocationScenarios.delete",
    ] as const)
      holdMutation(path);
  });

  it("renders relocation form fields and key section headers", async () => {
    const { ToolsContent } =
      await import("@/app/(dashboard)/tools/tools-content");
    render(<ToolsContent />);

    // Page header
    expect(screen.getByText("Relocation")).toBeInTheDocument();

    // Form fields for current and target location
    expect(screen.getByText("Current Budget")).toBeInTheDocument();
    expect(screen.getByText("Relocation Budget")).toBeInTheDocument();

    // Year-adjustments panel header
    expect(
      screen.getByText("Year-by-Year Expense Adjustments"),
    ).toBeInTheDocument();

    // Portfolio projection comparison table header
    expect(
      screen.getByText("Portfolio Projection Comparison"),
    ).toBeInTheDocument();
  });

  it("reads ages from people, never running a projection for them", async () => {
    const { ToolsContent } =
      await import("@/app/(dashboard)/tools/tools-content");
    render(<ToolsContent />);
    expect(queryCalls("people.list").length).toBeGreaterThan(0);
    expect(queryCalls("projection.computeProjection")).toEqual([]);
  });

  it("with no budget profile, Save is disabled and the page says why", async () => {
    setQuery("budget.listProfileChoices", []);
    const { ToolsContent } =
      await import("@/app/(dashboard)/tools/tools-content");
    render(<ToolsContent />);

    expect(screen.getByRole("button", { name: /^Save$/i })).toBeDisabled();
    expect(screen.getByText(/budget profile first/i)).toBeInTheDocument();
    // No profile id stands in for the missing one: neither query runs.
    for (const path of [
      "projection.computeRelocationAnalysis",
      "projection.computeRelocationFiProjection",
    ] as const)
      expect(new Set(queryCalls(path))).toEqual(new Set([skipToken]));
  });

  it.each([
    [1, 1],
    [3, 1],
  ])(
    "the current arm reads the Budget page's active column (%i) until one is picked, inside its profile's columns",
    async (activeColumn, sent) => {
      setQuery("budget.listProfileChoices", [
        { ...budgetProfiles[0]!, columnLabels: ["Lean", "Standard"] },
      ]);
      setQuery("settings.appSettings.list", [
        { key: "budget_active_column", value: activeColumn },
      ]);
      const { ToolsContent } =
        await import("@/app/(dashboard)/tools/tools-content");
      render(<ToolsContent />);

      const inputs = queryCalls("projection.computeRelocationAnalysis");
      expect(inputs.at(-1)).toMatchObject({
        currentBudgetColumn: sent,
        relocationBudgetColumn: 1,
      });
    },
  );

  it("waits for the active column before it sends an unpicked current arm", async () => {
    setQuery("settings.appSettings.list", undefined);
    const { ToolsContent } =
      await import("@/app/(dashboard)/tools/tools-content");
    render(<ToolsContent />);

    for (const path of [
      "projection.computeRelocationAnalysis",
      "projection.computeRelocationFiProjection",
    ] as const)
      expect(new Set(queryCalls(path))).toEqual(new Set([skipToken]));
  });

  it("invokes the save-scenario mutation path", async () => {
    const { ToolsContent } =
      await import("@/app/(dashboard)/tools/tools-content");
    render(<ToolsContent />);

    // Click the top-level Save button (no selectedScenarioId → opens dialog)
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    // A Name input appears inside the save dialog
    const nameInput = screen.getByPlaceholderText(/Scenario name/i);
    fireEvent.change(nameInput, { target: { value: "My Move" } });

    // There are now 2 Save buttons: the top one and the dialog one — click
    // the dialog Save (second occurrence) to trigger the mutation.
    const saveBtns = screen.getAllByRole("button", { name: /^Save$/i });
    fireEvent.click(saveBtns[saveBtns.length - 1]!);

    expect(
      mutationCalls("projection.relocationScenarios.save"),
    ).not.toHaveLength(0);
  });
});
