import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { RothIraView } from "@/lib/pure/contributions/roth-ira";
import { buildRothIraView } from "@/lib/pure/contributions/roth-ira";

const state: { view: RothIraView | null } = { view: null };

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
// useRothIra is mocked above, so the line never reads this summary.
vi.mock("@/lib/hooks/use-household-income-summary", () => ({
  useHouseholdIncomeSummary: () => ({ data: undefined }),
}));

const { RothIraLine } = await import("@/components/taxes/roth-ira-line");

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

describe("RothIraLine", () => {
  it("a direct verdict that asks for a change names the step, emphasised", () => {
    state.view = viewFor("backdoor", 100_000);
    expect(state.view.judgement?.verdict).toBe("direct");
    render(<RothIraLine wageAgi={120_000} />);
    expect(screen.queryByText("Direct OK")).toBeNull();
    expect(screen.getByText("Switch to direct")).toHaveClass("text-primary");
  });

  it("a verdict with nothing to do shows the verdict, not emphasised", () => {
    state.view = viewFor("direct", 0);
    render(<RothIraLine wageAgi={120_000} />);
    expect(screen.getByText("Direct OK")).not.toHaveClass("text-primary");
  });
});
