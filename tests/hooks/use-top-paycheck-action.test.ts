/**
 * Contributions' one to-do line reads only the Paycheck sources (the IRS
 * caps and the milestones), never the rest of the recommendations set, and
 * picks what the whole set would: the top Paycheck item after dismissals.
 * Invented people and amounts.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTopPaycheckAction } from "@/lib/hooks/use-recommendations";
import { resetTrpcMock, setQuery } from "../components/trpc-mock";

const state = vi.hoisted(() => ({
  dismissals: {} as Record<string, unknown>,
}));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("../components/trpc-mock")).trpc,
}));
vi.mock("@/lib/hooks/use-contribution-summary-input", () => ({
  useContributionSummaryInput: () => ({}),
}));
vi.mock("@/lib/hooks/use-recommendation-dismissals", () => ({
  useRecommendationDismissals: () => ({
    dismissals: state.dismissals,
    today: "2026-11-02",
  }),
}));
const milestone = (id: string, nextStep: string, amount: number) => ({
  id,
  title: id,
  status: "behind",
  alert: true,
  headline: id,
  nextStep,
  focus: { topic: "contributionElections" },
  source: "moneyGuy",
  impact: { kind: "perYear", amount },
});
vi.mock("@/lib/hooks/use-milestones", () => ({
  useMilestones: () => ({
    isLoading: false,
    results: [
      // Ranks above every Paycheck item, but isn't one.
      milestone("foo3", "Pay off the example card", 9_000),
      milestone("savingsRate", "Save 2% more of pay", 5_000),
    ],
  }),
}));
// The other sources of the set: the line must never read them.
const { notRead } = vi.hoisted(() => ({
  notRead: (name: string) => () => {
    throw new Error(`${name} read for the Paycheck line`);
  },
}));
vi.mock("@/lib/hooks/use-data-source-statuses", () => ({
  useDataSourceStatuses: notRead("data sources"),
}));
vi.mock("@/lib/hooks/use-household-income-summary", () => ({
  useHouseholdIncomeSummary: notRead("income"),
}));
vi.mock("@/lib/hooks/use-roth-ira", () => ({ useRothIra: notRead("Roth") }));
vi.mock("@/lib/hooks/use-investing-findings", () => ({
  useInvestingFindings: notRead("investing"),
}));

beforeEach(() => {
  resetTrpcMock();
  state.dismissals = {};
  setQuery("contribution.computeSummary", {
    people: [
      {
        person: { id: 1, name: "Alex" },
        accountTypes: [
          {
            accountType: "401(k)",
            categoryKey: "401k",
            overBy: 0,
            capMessages: ["needs its owner's age to size the limit"],
          },
        ],
      },
    ],
    jointAccountTypes: [],
  });
});

describe("useTopPaycheckAction", () => {
  it("is the top Paycheck item, from the caps and milestones only", () => {
    const { result } = renderHook(() => useTopPaycheckAction());
    expect(result.current).toBe("Save 2% more of pay");
  });

  it("a dismissed item gives way to the next Paycheck item", () => {
    state.dismissals = { savingsRate: { until: null, urgency: "now" } };
    const { result } = renderHook(() => useTopPaycheckAction());
    expect(result.current).toBe(
      "Alex's 401(k): needs its owner's age to size the limit",
    );
  });

  it("only the IRS caps write a Paycheck item among the other sources", () => {
    const dir = path.join(process.cwd(), "src/lib/pure/advice");
    const writers = readdirSync(dir).filter(
      (f) =>
        f.startsWith("recommendations") &&
        readFileSync(path.join(dir, f), "utf8").includes('area: "paycheck"'),
    );
    expect(writers).toEqual(["recommendations-caps.ts"]);
  });
});
