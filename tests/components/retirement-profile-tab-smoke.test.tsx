import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { makePersonSettings } from "./fixtures/retirement-settings";
import {
  holdMutation,
  mutationCalls,
  resetTrpcMock,
  setQuery,
  settleMutation,
  utilsCalls,
  type MockOutput,
} from "./trpc-mock";

// Smoke test for RetirementProfileTab — the "Projection Assumptions" card
// relocated from the Retirement page to the Budget page's Retirement
// Profile tab. Verifies the moved content renders with real-shaped data
// and that the isAdmin gate survived the move: admin sees editable
// controls, non-admin sees the same
// values read-only. Child components stubbed so we don't pull in recharts
// or hit the engine — same pattern as retirement-content-smoke.test.tsx.

let currentRole: "admin" | "viewer" = "admin";

vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: currentRole, name: "Test", permissions: [] }),
  isAdmin: (u: { role: string }) => u.role === "admin",
}));

vi.mock("@/components/retirement/strategy-guide-panel", () => ({
  StrategyGuideButton: () => null,
}));

vi.mock("@/components/dashboard/utils", () => ({
  CardBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));

vi.mock("@/lib/hooks/use-debounced-value", () => ({
  useDebouncedValue: <T,>(v: T) => v,
}));
vi.mock("@/lib/hooks/use-persisted-setting", () => ({
  usePersistedSetting: <T,>(_key: string, initial: T) => [initial, vi.fn()],
}));
vi.mock("@/lib/hooks/use-active-contrib-profile", () => ({
  useActiveContributionProfile: () => [null, vi.fn()],
}));
vi.mock("@/lib/hooks/use-active-salary-profile", () => ({
  useActiveSalaryProfile: () => [null, vi.fn()],
}));
vi.mock("@/lib/context/scenario-context", () => ({
  useScenario: () => ({ activeScenario: null }),
}));

const mockSettings = {
  personId: 1,
  profileId: 1,
  retirementAge: 65,
  endAge: 95,
  returnAfterRetirement: "0.05",
  annualInflation: "0.03",
  salaryAnnualIncrease: "0.03",
  salaryCap: null,
  withdrawalStrategy: "fixed",
  withdrawalRate: "0.04",
  filingStatus: "single",
  postRetirementInflation: "0.03",
  socialSecurityMonthly: "2000",
  ssStartAge: 67,
  taxMultiplier: "1.0",
};

const mockProjectionData = {
  settings: mockSettings,
  people: [{ id: 1, name: "Alice", birthYear: 1990 }],
  perPersonSettings: null,
  // The server always sends a summary; an empty schedule is the least one.
  returnRateSummary: {
    currentRate: null,
    retirementRate: null,
    postRetirementRate: null,
    avgAccumulation: 0.07,
    schedule: [],
  },
  selectedScenario: null,
  combinedSalary: 100000,
  salaryByPerson: { 1: 100000 },
  accumulationBudgetProfileId: null,
  accumulationBudgetColumn: 0,
  decumulationBudgetProfileId: null,
  decumulationBudgetColumn: 0,
  budgetProfileSummaries: [],
};

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

describe("RetirementProfileTab smoke", () => {
  // The tab's first import transforms its whole tree; on a cold runner that
  // alone outlasts one case's timeout, so it is paid once here.
  beforeAll(async () => {
    await import("@/components/profiles/retirement/retirement-profile-tab");
  }, 120_000);

  beforeEach(() => {
    vi.clearAllMocks();
    currentRole = "admin";
    resetTrpcMock();
    setQuery("settings.appSettings.list", []);
    setQuery("contributionProfile.list", []);
    setQuery("salaryProfile.list", []);
    setQuery("retirement.retirementProfiles.list", []);
    // The fixture is a partial projection with the stored-row field types.
    setQuery(
      "projection.getProjectionMetadata",
      mockProjectionData as MockOutput<"projection.getProjectionMetadata">,
    );
    // retirement-profile-tab.tsx queries this directly (TaxesSection is a pure
    // presentational leaf, see retirement-sections-smoke.test.tsx) and
    // passes the result down as a prop. No data here matches "query hasn't
    // resolved yet" -- TaxesSection renders no recommendation either way, so
    // this smoke test's assertions are unaffected.
    setQuery("projection.computeWithdrawalBracketOptimizer", undefined);
    // RMD Handling's "Reinvested into" picker lists Retirement brokerages.
    setQuery("performance.performanceAccounts.list", []);
    // No write settled before (no onSuccess): keep it so.
    for (const path of [
      "retirement.retirementSettings.upsert",
      "retirement.retirementSettings.upsertPersonRaiseRate",
      "retirement.retirementProfilePeople.upsertPerson",
      "retirement.retirementProfilePeople.upsertHouseholdFields",
      "retirement.retirementProfiles.update",
    ] as const)
      holdMutation(path);
  });

  it("renders the relocated Projection Assumptions content", async () => {
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    render(<RetirementProfileTab />);
    expect(screen.getByText("Projection Assumptions")).toBeInTheDocument();
    expect(
      screen.getByText("Retirement budget and strategy"),
    ).toBeInTheDocument();
    expect(screen.getByText("Plan Assumptions")).toBeInTheDocument();
    expect(screen.getByText("Taxes in Retirement")).toBeInTheDocument();
  });

  it("the Retirement budget's set amount opens and saves unchanged as whole dollars", async () => {
    setQuery("projection.getProjectionMetadata", {
      ...mockProjectionData,
      budgetProfileSummaries: [
        {
          id: 7,
          name: "Budget",
          isActive: true,
          columnLabels: ["Base"],
          columnTotals: [10_000],
          columnMonths: null,
          weightedAnnualTotal: null,
        },
      ],
    } as MockOutput<"projection.getProjectionMetadata">);
    // As both databases return the stored money column.
    setQuery("retirement.retirementProfiles.list", [
      { id: 1, name: "Current", retirementBudgetAmount: "90000.00" },
    ]);
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    const view = within(render(<RetirementProfileTab />).container);
    fireEvent.click(view.getByText("$90,000.00/yr"));
    fireEvent.blur(view.getByDisplayValue("90000"));
    expect(mutationCalls("retirement.retirementProfiles.update")).toEqual([]);
    fireEvent.click(view.getByText("$90,000.00/yr"));
    fireEvent.change(view.getByDisplayValue("90000"), {
      target: { value: "80000" },
    });
    fireEvent.blur(view.getByDisplayValue("80000"));
    expect(mutationCalls("retirement.retirementProfiles.update")).toEqual([
      { id: 1, retirementBudgetAmount: 80_000 },
    ]);
  });

  it("picking the Retirement budget's Budget Profile saves it and its column in one write", async () => {
    const summary = {
      isActive: false,
      columnLabels: ["Base"],
      columnTotals: [10_000],
      columnMonths: null,
      weightedAnnualTotal: null,
    };
    setQuery("projection.getProjectionMetadata", {
      ...mockProjectionData,
      budgetProfileSummaries: [
        { ...summary, id: 7, name: "Budget", isActive: true },
        { ...summary, id: 8, name: "Lean" },
      ],
    } as MockOutput<"projection.getProjectionMetadata">);
    setQuery("retirement.retirementProfiles.list", [
      { id: 1, name: "Current", retirementBudgetAmount: null },
    ]);
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    render(<RetirementProfileTab />);
    fireEvent.change(screen.getByRole("combobox", { name: "Budget Source" }), {
      target: { value: "8" },
    });
    expect(mutationCalls("retirement.retirementProfiles.update")).toEqual([
      { id: 1, retirementBudgetProfileId: 8 },
    ]);
  });

  it("a settings save shows at once, and a refused one shows the stored value again", async () => {
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    const view = render(<RetirementProfileTab />);
    const inflation = () =>
      within(screen.getByText("Inflation").parentElement!);
    fireEvent.click(inflation().getByRole("button"));
    const input = inflation().getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.blur(input);
    const upsert = "retirement.retirementSettings.upsert";
    await waitFor(() => expect(mutationCalls(upsert)).toHaveLength(1));
    view.rerender(<RetirementProfileTab />);
    expect(inflation().getByText("25.00%")).toBeInTheDocument();
    settleMutation(upsert, { error: new Error("Must be from -10% to 20%") });
    view.rerender(<RetirementProfileTab />);
    expect(inflation().getByText("3.00%")).toBeInTheDocument();
  });

  it("every save ends by re-reading the settings, so a late refusal can't hide a later save", async () => {
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    render(<RetirementProfileTab />);
    const inflation = () =>
      within(screen.getByText("Inflation").parentElement!);
    const upsert = "retirement.retirementSettings.upsert";
    for (const value of ["25", "4"]) {
      fireEvent.click(inflation().getByRole("button"));
      const input = inflation().getByRole("spinbutton");
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    }
    await waitFor(() => expect(mutationCalls(upsert)).toHaveLength(2));
    const rereads = () => utilsCalls("projection.invalidate").length;
    settleMutation(upsert, { index: 1 });
    expect(rereads()).toBe(1);
    // The first save's refusal comes last: its rollback is followed by a re-read.
    settleMutation(upsert, {
      index: 0,
      error: new Error("Must be from -10% to 20%"),
    });
    expect(rereads()).toBe(2);
  });

  it("admin: strategy select and tax controls are enabled", async () => {
    currentRole = "admin";
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    render(<RetirementProfileTab />);
    for (const sel of screen.getAllByRole("combobox")) {
      expect(sel).not.toBeDisabled();
    }
  });

  it("non-admin: strategy select and tax controls render disabled, values still visible", async () => {
    currentRole = "viewer";
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    render(<RetirementProfileTab />);
    // Withdrawal Strategy select (retirementSettings.upsert-backed).
    const strategySelect = screen.getByDisplayValue("Fixed Real");
    expect(strategySelect).toBeDisabled();
    // Filing-status select inside TaxesSection is also upsert-backed.
    for (const btn of screen.getAllByRole("button", { name: "Off" })) {
      expect(btn).toBeDisabled();
    }
    // Values remain visible — read-only, not hidden.
    expect(screen.getByText("Taxes in Retirement")).toBeInTheDocument();
  });
});

// A cleared percent field is no edit: it never saves 0%.
describe("RetirementProfileTab: clearing a percent field", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentRole = "admin";
  });

  async function clearRaise(label: string) {
    const { RetirementProfileTab } =
      await import("@/components/profiles/retirement/retirement-profile-tab");
    render(<RetirementProfileTab />);
    const field = within(screen.getByText(label).parentElement!);
    fireEvent.click(field.getByRole("button"));
    const input = field.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
  }

  it.each(["Pre-Retirement Raise", "Inflation"])(
    "one person: a cleared %s writes nothing",
    async (label) => {
      await clearRaise(label);
      expect(mutationCalls("retirement.retirementSettings.upsert")).toEqual([]);
    },
  );

  it("two people: a cleared person's raise writes nothing", async () => {
    const people = [1, 2].map((personId) =>
      makePersonSettings({ personId, name: `P${personId}` }),
    );
    setQuery("projection.getProjectionMetadata", {
      ...mockProjectionData,
      perPersonSettings: people,
    } as MockOutput<"projection.getProjectionMetadata">);
    await clearRaise("P2's Pre-Retirement Raise");
    expect(
      mutationCalls("retirement.retirementSettings.upsertPersonRaiseRate"),
    ).toEqual([]);
  });
});
