import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ContributionSnapshot } from "@/components/contributions/contribution-snapshot";
import {
  holdMutation,
  resetTrpcMock,
  setQuery,
  setQueryState,
  type MockOutput,
} from "./trpc-mock";

vi.mock("@/components/ui/help-tip", () => ({
  HelpTip: () => null,
}));

vi.mock("@/lib/context/user-context", () => ({
  useUser: () => ({ role: "viewer", name: "Test", permissions: [] }),
  isAdmin: (u: { role: string }) => u.role === "admin",
  hasPermission: () => true,
}));
vi.mock("@/lib/hooks/use-persisted-setting", () => ({
  usePersistedSetting: () => [null, vi.fn()],
}));

vi.mock("@/lib/context/scenario-context", () => ({
  useScenario: () => ({ viewMode: "projected" }),
}));

vi.mock("@/lib/utils/colors", () => ({
  accountColor: () => "bg-blue-500",
  accountMatchColor: () => "bg-blue-200",
  accountBorderColor: () => "border-blue-300",
  accountTextColor: () => "text-blue-600",
}));

vi.mock("@/lib/hooks/use-high-income-line", () => ({
  useHighIncomeLine: () => ({
    threshold: 200_000,
    basis: "MFJ",
    defaultThreshold: 200_000,
    setSaved: vi.fn(),
  }),
}));

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

const SUMMARY = "contribution.computeSummary";
/** The summary answers with `data` (a partial fixture, loosely typed). */
const summary = (data: unknown) =>
  setQuery(SUMMARY, data as MockOutput<typeof SUMMARY>);

const basePerson = { id: 1, name: "Alice" };

function makeAccountType(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    accountType: "401k",
    categoryKey: "401k",
    overBy: 0,
    capMessages: [],
    parentCategory: "Retirement",
    hasDiscountBar: false,
    employerMatchLabel: "match",
    isJoint: false,
    limit: 23000,
    currentPctOfSalary: 10,
    bonusContrib: 0,
    employeeContrib: 5000,
    employerMatch: 1000,
    totalContrib: 6000,
    tradContrib: 5000,
    taxFreeContrib: 0,
    views: {
      projected: {
        employeeContrib: 5000,
        employerMatch: 1000,
        totalContrib: 6000,
        fundingPct: 0.25,
        fundingMissing: 0,
        pctOfSalaryToMax: 40,
      },
    },
    ...overrides,
  };
}

function makeData(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    people: [
      {
        person: basePerson,
        checksThisYear: 26,
        accountTypes: [makeAccountType()],
        totals: {
          views: {
            projected: {
              retirementWithoutMatch: 5000,
              retirementWithMatch: 6000,
              portfolioWithoutMatch: 0,
              portfolioWithMatch: 0,
              totalWithoutMatch: 5000,
              totalWithMatch: 6000,
            },
          },
        },
      },
    ],
    jointAccountTypes: [],
    jointTotals: { totalWithoutMatch: 0, totalWithMatch: 0 },
    limits: {},
    ...overrides,
  };
}

describe("ContributionSnapshot", () => {
  beforeEach(() => {
    resetTrpcMock();
    // Reached via useEffectiveSalaryProfileId → useActiveSalaryProfile.
    // An empty list is the "nothing to resolve" case: the hook leaves the
    // active id alone rather than re-pointing it.
    setQuery("salaryProfile.list", []);
    holdMutation("salaryProfile.setActive");
  });

  it("renders nothing while loading", () => {
    setQueryState(SUMMARY, { isLoading: true });
    const { container } = render(<ContributionSnapshot />);
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("renders the failure and Retry on query error", () => {
    setQueryState(SUMMARY, { error: new Error("boom") });
    render(<ContributionSnapshot />);
    expect(
      screen.getByText("Couldn't load the contribution snapshot. Try again."),
    ).toBeInTheDocument();
  });

  it("renders nothing when there is no people data", () => {
    summary({ people: [], jointAccountTypes: [] });
    const { container } = render(<ContributionSnapshot />);
    expect(container.firstChild).toBeNull();
  });

  it("renders the household snapshot heading with seeded data", () => {
    summary(makeData());
    render(<ContributionSnapshot />);
    expect(
      screen.getByText("Household Contribution Snapshot"),
    ).toBeInTheDocument();
  });

  it("renders per-person account type card with employee contribution", () => {
    summary(makeData());
    render(<ContributionSnapshot />);
    expect(screen.getByText("401k")).toBeInTheDocument();
    expect(screen.getAllByText("$5,000.00").length).toBeGreaterThan(0);
  });

  it("shows Over limit and what to fix from the cap pass", () => {
    const msg = "$11,500 over the IRS limit — set it to at most 20.41% of pay.";
    summary(
      makeData({
        people: [
          {
            ...makeData().people[0]!,
            accountTypes: [
              makeAccountType({ overBy: 11500, capMessages: [msg] }),
            ],
          },
        ],
      }),
    );
    render(<ContributionSnapshot />);
    expect(screen.getByText("Over limit")).toBeInTheDocument();
    expect(screen.getByText(msg)).toBeInTheDocument();
  });

  it("names Family beside an HSA whose limit is sized at Family, a catch-up included", () => {
    // Made-up figures: a $8,750 family limit plus a $1,000 catch-up.
    const hsa = (limitCoverage: string) =>
      makeData({
        people: [
          {
            ...makeData().people[0]!,
            accountTypes: [
              makeAccountType({
                accountType: "HSA",
                categoryKey: "hsa",
                groupKey: "hsa",
                limit: 9750,
                limitCoverage,
              }),
            ],
          },
        ],
        limits: { hsa_family_limit: 8750 },
      });
    summary(hsa("family"));
    const { unmount } = render(<ContributionSnapshot />);
    expect(screen.getByText("(Family)")).toBeInTheDocument();
    unmount();
    summary(hsa("self_only"));
    render(<ContributionSnapshot />);
    expect(screen.queryByText("(Family)")).not.toBeInTheDocument();
  });

  it("renders household totals section", () => {
    summary(makeData());
    render(<ContributionSnapshot />);
    expect(screen.getByText("Retirement")).toBeInTheDocument();
    expect(screen.getByText("Brokerage")).toBeInTheDocument();
    expect(screen.getByText("Total Portfolio")).toBeInTheDocument();
  });

  it("renders joint account type once without per-person breakdown", () => {
    summary(
      makeData({
        people: [
          {
            person: basePerson,
            checksThisYear: 26,
            accountTypes: [],
            totals: {
              views: {
                projected: {
                  retirementWithoutMatch: 0,
                  retirementWithMatch: 0,
                  portfolioWithoutMatch: 0,
                  portfolioWithMatch: 0,
                  totalWithoutMatch: 0,
                  totalWithMatch: 0,
                },
              },
            },
          },
        ],
        jointAccountTypes: [
          {
            accountType: "brokerage",
            categoryKey: "brokerage",
            overBy: 0,
            capMessages: [],
            parentCategory: "Portfolio",
            hasDiscountBar: false,
            employerMatchLabel: "match",
            isJoint: true,
            employeeContrib: 2000,
            employerMatch: 0,
            totalContrib: 2000,
            afterTaxContrib: 2000,
            tradContrib: 0,
            taxFreeContrib: 0,
            hsaContrib: 0,
            views: Object.fromEntries(
              ["projected", "blended", "ytd"].map((v) => [
                v,
                { employeeContrib: 2000, employerMatch: 0, totalContrib: 2000 },
              ]),
            ),
          },
        ],
      }),
    );
    render(<ContributionSnapshot />);
    expect(screen.getByText("brokerage")).toBeInTheDocument();
    expect(screen.getByText(/\(Joint\)/)).toBeInTheDocument();
  });
});
