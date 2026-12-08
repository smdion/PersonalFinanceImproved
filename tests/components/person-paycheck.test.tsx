import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PersonPaycheck } from "@/components/paycheck/person-paycheck";
import type { PaycheckResult } from "@/lib/pure/paycheck/paycheck.types";

vi.mock("@/components/ui/inline-edit", () => ({
  InlineEdit: ({
    value,
    formatDisplay,
  }: {
    value: string;
    formatDisplay?: (v: string) => string;
  }) => (
    <span data-testid="inline-edit">
      {formatDisplay ? formatDisplay(value) : value}
    </span>
  ),
}));

vi.mock("@/lib/utils/format", () => ({
  formatCurrency: (n: number) => `$${Math.round(n).toLocaleString()}`,
}));

vi.mock("@/lib/context/scenario-context", () => ({
  useScenario: () => ({ isInScenario: false }),
}));

vi.mock("@/components/paycheck/pay-stub", () => ({
  PayStub: () => <div data-testid="pay-stub">PayStub</div>,
}));

vi.mock("@/components/paycheck/annual-summary", () => ({
  AnnualSummary: () => <div data-testid="annual-summary">AnnualSummary</div>,
}));

vi.mock("@/components/paycheck/other-pay-section", () => ({
  OtherPaySection: () => <div data-testid="other-pay" />,
}));
vi.mock("@/components/paycheck/bonus-section", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/components/paycheck/bonus-section")
  >()),
  BonusSection: () => <div data-testid="bonus-section">BonusSection</div>,
}));

vi.mock("@/components/paycheck/tax-withholding-section", () => ({
  TaxWithholdingSection: () => (
    <div data-testid="tax-withholding-section">TaxWithholdingSection</div>
  ),
}));

vi.mock("@/components/contributions/contributions-section", () => ({
  ContributionsSection: () => (
    <div data-testid="contributions-section">ContributionsSection</div>
  ),
}));

vi.mock("@/components/paycheck/add-deduction-form", () => ({
  AddDeductionForm: () => (
    <div data-testid="add-deduction-form">AddDeductionForm</div>
  ),
}));

vi.mock("@/components/paycheck/ss-cap-indicator", () => ({
  SSCapIndicator: () => null,
}));

vi.mock("@/components/savings/extra-paycheck-rules-editor", () => ({
  ExtraPaycheckDestinationToggle: () => (
    <div data-testid="extra-paycheck-toggle">
      ExtraPaycheckDestinationToggle
    </div>
  ),
}));

const baseJob = {
  id: 1,
  employerName: "Acme Corp",
  title: "Software Engineer" as string | null,
  annualSalary: "120000",
  bonusPercent: "10",
  bonusMultiplier: "1",
  bonusOverride: null as string | null,
  bonusMonth: 3 as number | null,
  bonusDayOfMonth: 15 as number | null,
  payPeriod: "biweekly",
  payWeek: "A",
  personId: 1,
  w4FilingStatus: "married",
  w4Box2cChecked: false,
  additionalFedWithholding: 0,
  extraPaycheckRouting: null,
  startDate: "2020-01-01",
};

const basePaycheck: PaycheckResult = {
  gross: 4615.38,
  earnings: [],
  preTaxDeductions: [],
  federalTaxableGross: 4615.38,
  federalWithholding: 692.31,
  ficaWages: 4615.38, // no pre-tax deductions
  ficaSS: 286.15,
  ficaMedicare: 66.92,
  postTaxDeductions: [],
  netPay: 3200,
  bonusEstimate: {
    bonusGross: 12000,
    bonusNet: 9360,
    bonusFederalWithholding: 2640,
    bonusFica: 0,
    bonusContributions: 0,
    bonusFicaWages: 12000,
    bonusFederalTaxable: 12000,
    bonusLines: [],
  },
  bonusPeriod: null,
  extraPaycheckMonths: [],
  yearSchedule: [],
  periodsPerYear: 26,
  periodsElapsedYtd: 0,
  periodsBeforeStart: 0,
  bonusBeforeStart: false,
  bonusAfterEnd: false,
  bonusUndated: false,
  nextPayDate: "2026-01-09",
  payFrequencyLabel: "Biweekly",
  warnings: [],
};

const defaultProps = {
  person: { name: "Alice", id: 1 },
  job: baseJob,
  salary: 120000,
  paycheck: basePaycheck,
  resolvedBonusTerms: {
    bonusPercent: 0.1,
    bonusMultiplier: 1,
    monthsInBonusYear: 12,
    bonusOverride: null,
  },
  fullFormulaBonusEstimate: basePaycheck.bonusEstimate,
  ficaRates: null,
  mode: "projected" as const,
  rawDeductions: [],
  rawContribs: [],
  bonusCheckAccounts: [],
  bonusDestination: "budget" as const,
  perContribData: [],
  contribExpanded: true,
  onToggleContrib: vi.fn(),
  interaction: {
    kind: "live" as const,
    handlers: {
      onUpdateJob: vi.fn(),
      onUpdateDeduction: vi.fn(),
      onUpdateContrib: vi.fn(),
    },
  },
};

describe("PersonPaycheck", () => {
  it("renders person name", () => {
    render(<PersonPaycheck {...defaultProps} />);
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("renders employer and title", () => {
    render(<PersonPaycheck {...defaultProps} />);
    expect(screen.getByText("Software Engineer")).toBeInTheDocument();
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
  });

  it("renders salary via InlineEdit", () => {
    render(<PersonPaycheck {...defaultProps} />);
    expect(screen.getByText("$120,000")).toBeInTheDocument();
  });

  it("shows the bonus right below the annual salary, the figure the card computes", () => {
    render(<PersonPaycheck {...defaultProps} />);
    const salaryCaption = screen.getByText("annual salary");
    const bonus = screen.getByText("$12,000 bonus");
    expect(salaryCaption.nextElementSibling).toBe(bonus);
  });

  it("shows no bonus in the header when the bonus is $0", () => {
    render(
      <PersonPaycheck
        {...defaultProps}
        paycheck={{
          ...basePaycheck,
          bonusEstimate: { ...basePaycheck.bonusEstimate, bonusGross: 0 },
        }}
      />,
    );
    expect(screen.getByText("annual salary")).toBeInTheDocument();
    expect(screen.queryByText(/ bonus$/)).toBeNull();
  });

  it("composes the pay stub, annual summary and contributions sections", () => {
    render(<PersonPaycheck {...defaultProps} />);
    expect(screen.getByTestId("pay-stub")).toBeInTheDocument();
    expect(screen.getByTestId("annual-summary")).toBeInTheDocument();
    expect(screen.getByTestId("contributions-section")).toBeInTheDocument();
  });

  // pay-schedule-info.tsx is retired (Stage B) — its 4 fields moved into
  // the Salary Profile entry editor (SalaryProfileManager).

  it("renders without title when job.title is null", () => {
    render(
      <PersonPaycheck {...defaultProps} job={{ ...baseJob, title: null }} />,
    );
    expect(screen.queryByText("Software Engineer")).toBeNull();
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
  });
});
