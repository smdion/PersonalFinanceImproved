import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { RothIraView } from "@/lib/pure/contributions/roth-ira";
import type { PaycheckSummaryQuery } from "@/lib/hooks/use-household-income-summary";
import { buildRothIraView } from "@/lib/pure/contributions/roth-ira";
import { TooltipProvider } from "@/components/ui/tooltip";

const state: { view: RothIraView | null } = { view: null };

vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "admin" }),
  hasPermission: () => true,
  isAdmin: () => true,
}));
vi.mock("@/lib/hooks/use-roth-ira", () => ({
  useRothIra: () => ({
    isLoading: false,
    available: true,
    view: state.view,
    taxYear: 2026,
    inputs: null,
    marginSetting: null,
    setMarginSetting: vi.fn(),
  }),
}));

const { RothIraSection } = await import("@/components/taxes/roth-ira-section");

// useRothIra is mocked above, so the section reads only the summary's
// household tax and people.
const summary = {
  data: { householdTax: { wageAgi: 120_000 }, people: [] },
  // eslint-disable-next-line no-restricted-syntax -- an invented query result holds only the fields the section reads
} as unknown as PaycheckSummaryQuery;

const renderSection = () =>
  render(
    <TooltipProvider>
      <RothIraSection summary={summary} />
    </TooltipProvider>,
  );

// Fictional phase-out range; income far below it, so the verdict is "direct".
const viewFor = (route: "direct" | "backdoor", preTaxIra: number) =>
  buildRothIraView({
    rothIra: {
      filingStatus: "MFJ",
      phaseOut: { start: 200_000, end: 210_000 },
      spouses: [],
      people: [
        {
          personId: 1,
          name: "Ana",
          compensation: 120_000,
          iraLimit: 7000,
          hasEmployerPlan: true,
          iraRoom: null,
          rothRoute: route,
        },
      ],
    },
    wageAgi: 120_000,
    investmentIncome: 0,
    preTaxIraByPerson: preTaxIra ? [{ personId: 1, amount: preTaxIra }] : [],
    otherIraByPerson: [{ personId: 1, amount: 0 }],
    marginOverride: null,
  });

describe("RothIraSection summary", () => {
  it("a direct verdict that asks the user to act is not muted", () => {
    state.view = viewFor("backdoor", 100_000);
    expect(state.view.judgement?.verdict).toBe("direct");
    renderSection();
    const summary = screen.getByText(/contribute directly\.$/);
    expect(summary).toHaveClass("text-primary");
    expect(summary).not.toHaveClass("text-muted");
  });

  it("renders nothing until the summary has a household tax", () => {
    state.view = viewFor("direct", 0);
    const { container } = render(
      // eslint-disable-next-line no-restricted-syntax -- a query that hasn't answered yet: no data
      <RothIraSection summary={{} as unknown as PaycheckSummaryQuery} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("a verdict with nothing to do is muted", () => {
    state.view = viewFor("direct", 0);
    renderSection();
    expect(screen.getByText("Direct Roth IRA contribution OK.")).toHaveClass(
      "text-muted",
    );
  });
});
