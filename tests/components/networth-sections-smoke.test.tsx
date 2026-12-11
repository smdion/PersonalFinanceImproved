import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// Smoke tests for src/components/net-worth/ — this directory previously had
// zero test coverage. These are pure presentational components (props in,
// JSX out; no tRPC calls of their own — data is fetched by the parent
// net-worth page), so we render them directly with representative props.
// Follows the leaf-component smoke pattern from
// tests/components/contribution-accounts-card.test.tsx: mock HelpTip
// (radix tooltip — noisy/irrelevant to these tests) and recharts (heavy,
// canvas-less in happy-dom), exercise real Card/InlineEdit.

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: () => null,
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  LineChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="line-chart">{children}</div>
  ),
  Line: ({ name }: { name?: string }) => <div data-testid="line">{name}</div>,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

import { AssetsLiabilitiesCards } from "@/components/net-worth/assets-liabilities-cards";
import { FinancialIndependenceCard } from "@/components/net-worth/financial-independence-card";

let projectedFi: {
  isLoading: boolean;
  hasProjection: boolean;
  isScenario: boolean;
  fi: { year: number; age: number } | null;
} = { isLoading: false, hasProjection: false, isScenario: false, fi: null };
vi.mock("@/lib/hooks/use-dashboard-projection", () => ({
  useProjectedFiYear: () => projectedFi,
}));
import { NetWorthComposition } from "@/components/net-worth/net-worth-composition";
import { JourneyToAbundanceChart } from "@/components/net-worth/journey-to-abundance-chart";
import type { HistoryRow } from "@/components/net-worth/types";

describe("AssetsLiabilitiesCards smoke", () => {
  const baseProps = {
    portfolioTotal: 500000,
    portfolioAccounts: [
      { taxType: "preTax", amount: 300000 },
      { taxType: "taxFree", amount: 200000 },
    ],
    byTaxType: new Map([
      ["preTax", 300000],
      ["taxFree", 200000],
    ]),
    cash: 20000,
    cashSource: "manual" as const,
    displayHomeValue: 400000,
    otherAssets: 0,
    mortgageBalance: 250000,
    otherLiabilities: {
      manual: 0,
      itemized: 0,
      creditCardMapped: 0,
      creditCardMissing: 0,
    },
    totalLiabilities: 250000,
    useMarketValue: true,
    hasHouse: true,
    onSettingUpdate: vi.fn(),
  };

  it("renders without crashing with a house and manual cash", () => {
    render(<AssetsLiabilitiesCards {...baseProps} />);
    expect(screen.getByText("Assets")).toBeInTheDocument();
    expect(screen.getByText("Liabilities")).toBeInTheDocument();
    expect(screen.getByText("Mortgage Balance")).toBeInTheDocument();
    expect(screen.getByText("Home Equity")).toBeInTheDocument();
  });

  it("shows synced cash badge when cashSource is not manual", () => {
    render(<AssetsLiabilitiesCards {...baseProps} cashSource="ynab" />);
    expect(screen.getByText("Synced from YNAB")).toBeInTheDocument();
  });

  it("hides house-related rows when hasHouse is false (no mortgage/equity)", () => {
    render(<AssetsLiabilitiesCards {...baseProps} hasHouse={false} />);
    expect(screen.queryByText("Mortgage Balance")).toBeNull();
    expect(screen.queryByText("Home Equity")).toBeNull();
  });

  it("renders itemized other assets when otherAssetItems is populated", () => {
    render(
      <AssetsLiabilitiesCards
        {...baseProps}
        otherAssetItems={[
          { name: "Crypto", value: 15000, synced: false },
          { name: "Collectibles", value: 5000, synced: false },
        ]}
      />,
    );
    expect(screen.getByText("Crypto")).toBeInTheDocument();
    expect(screen.getByText("Collectibles")).toBeInTheDocument();
  });

  it("always offers the typed figure; lists the debts list and mapped cards when present", () => {
    const { rerender } = render(<AssetsLiabilitiesCards {...baseProps} />);
    expect(screen.getByText(/Other debts, not itemized/)).toBeInTheDocument();
    expect(screen.queryByText(/Debts \(list\)/)).toBeNull();
    rerender(
      <AssetsLiabilitiesCards
        {...baseProps}
        otherLiabilities={{
          manual: 500,
          itemized: 12000,
          creditCardMapped: 800,
          creditCardMissing: 0,
        }}
      />,
    );
    expect(screen.getByText(/Debts \(list\)/)).toBeInTheDocument();
    expect(
      screen.getByText(/Credit cards \(from budget\)/),
    ).toBeInTheDocument();
  });

  it("names mapped cards the budget app lacks, even when no card is left", () => {
    render(
      <AssetsLiabilitiesCards
        {...baseProps}
        cashMissingAccounts={1}
        otherLiabilities={{
          manual: 0,
          itemized: 0,
          creditCardMapped: 0,
          creditCardMissing: 2,
        }}
      />,
    );
    expect(screen.getByText("2 mapped cards missing")).toBeInTheDocument();
    expect(screen.getByText("1 mapped account missing")).toBeInTheDocument();
  });
});

describe("FinancialIndependenceCard smoke", () => {
  const baseProps = {
    fiTarget: 1000000,
    fiProgress: 0.5,
    portfolioTotal: 480000,
    cash: 20000,
    withdrawalRate: 0.04,
  };

  it("asks for a retirement setup when there's no projection yet", () => {
    projectedFi = {
      isLoading: false,
      hasProjection: false,
      isScenario: false,
      fi: null,
    };
    render(<FinancialIndependenceCard {...baseProps} />);
    expect(screen.getByText("Set up retirement")).toBeInTheDocument();
  });

  it("says when the projection never reaches FI", () => {
    projectedFi = {
      isLoading: false,
      hasProjection: true,
      isScenario: false,
      fi: null,
    };
    render(<FinancialIndependenceCard {...baseProps} />);
    expect(
      screen.getByText("Not reached in the projection"),
    ).toBeInTheDocument();
  });

  it("renders the projected FI year from the live projection", () => {
    projectedFi = {
      isLoading: false,
      hasProjection: true,
      isScenario: false,
      fi: { year: 2045, age: 55 },
    };
    render(<FinancialIndependenceCard {...baseProps} />);
    expect(screen.getByText("2045")).toBeInTheDocument();
    expect(screen.getByText("From your projection")).toBeInTheDocument();
  });

  it("shows Reached once FI progress is complete", () => {
    projectedFi = {
      isLoading: false,
      hasProjection: true,
      isScenario: false,
      fi: null,
    };
    render(<FinancialIndependenceCard {...baseProps} fiProgress={1.1} />);
    expect(screen.getByText("Reached")).toBeInTheDocument();
  });

  it("has no expense scenario picker (the FI target reads the active budget column)", () => {
    render(<FinancialIndependenceCard {...baseProps} />);
    expect(screen.queryByText(/Expense Scenario/)).toBeNull();
  });
});

describe("NetWorthComposition smoke", () => {
  const baseProps = {
    portfolioTotal: 500000,
    displayHomeValue: 400000,
    cash: 20000,
    otherAssets: 0,
    totalLiabilities: 250000,
    displayNetWorth: 670000,
    hasHouse: true,
  };

  it("renders without crashing and shows Net Worth total", () => {
    render(<NetWorthComposition {...baseProps} />);
    expect(screen.getByText("Net Worth Composition")).toBeInTheDocument();
    expect(screen.getByText("Net Worth")).toBeInTheDocument();
  });

  it("omits the Home segment when hasHouse is false", () => {
    render(<NetWorthComposition {...baseProps} hasHouse={false} />);
    expect(screen.queryByText("Home")).toBeNull();
  });

  it("includes an Other segment when otherAssets > 0", () => {
    render(<NetWorthComposition {...baseProps} otherAssets={10000} />);
    expect(screen.getByText("Other")).toBeInTheDocument();
  });
});

describe("JourneyToAbundanceChart smoke", () => {
  const mkRow = (overrides: Partial<HistoryRow>): HistoryRow => ({
    year: 2020,
    netWorth: 100000,
    portfolioTotal: 80000,
    cash: 10000,
    houseValue: 0,
    mortgageBalance: 0,
    totalLiabilities: 0,
    grossIncome: 0,
    effectiveIncome: 0,
    averageAge: 30,
    isCurrent: false,
    ...overrides,
  });

  it("renders nothing (returns null) when fewer than 2 history rows are given", () => {
    const { container } = render(
      <JourneyToAbundanceChart
        history={[mkRow({ year: 2020 })]}
        primaryBirthYear={1990}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders chart + benchmark note when populated without income data", () => {
    render(
      <JourneyToAbundanceChart
        history={[
          mkRow({ year: 2020, averageAge: 30 }),
          mkRow({ year: 2021, averageAge: 31 }),
        ]}
        primaryBirthYear={1990}
      />,
    );
    expect(screen.getByText("Journey to Abundance")).toBeInTheDocument();
    expect(screen.getByTestId("line-chart")).toBeInTheDocument();
    expect(
      screen.getByText(/Add gross income to annual net worth records/i),
    ).toBeInTheDocument();
  });

  it("renders benchmark lines and omits the note when income data is present", () => {
    render(
      <JourneyToAbundanceChart
        history={[
          mkRow({ year: 2020, averageAge: 30, effectiveIncome: 100000 }),
          mkRow({ year: 2021, averageAge: 31, effectiveIncome: 105000 }),
        ]}
        primaryBirthYear={1990}
      />,
    );
    expect(screen.getByText("Avg Wealth")).toBeInTheDocument();
    expect(screen.getByText("Prodigious Wealth")).toBeInTheDocument();
    expect(
      screen.queryByText(/Add gross income to annual net worth records/i),
    ).toBeNull();
  });
});
