/**
 * Smoke test before the split of contribution-profile-manager.tsx (RULES §
 * Refactoring: smoke tests before any split; target-architecture § 8.7:
 * smoke + one mutation per editor). A dated temporary net: the split that
 * replaces the file replaces this test.
 *
 * One invented household (Dana and Eli, two jobs, three contribution
 * accounts, one deduction) with two profiles. Covers the manager (list,
 * summary, activate), the read-only panel, the inline editor (value, match
 * and cap commits), and the new-profile editor (create, with a match, a cap
 * and a deduction).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { RouterOutputs } from "@/lib/trpc";
import { formatCurrency } from "@/lib/utils/format";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import {
  mutationCalls,
  resetTrpcMock,
  setMutationResult,
  setQuery,
} from "./trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
  confirm: vi.fn(async () => true),
  confirmWithDiff: vi.fn(async () => true),
  promptText: vi.fn(async () => null),
}));

import { TooltipProvider } from "@/components/ui/tooltip";
import { ContributionProfileManager } from "@/components/profiles/contribution/contribution-profile-manager";

const renderManager = (locked = false) =>
  render(
    <TooltipProvider>
      <ContributionProfileManager canEdit locked={locked} />
    </TooltipProvider>,
  );

type ProfileList = RouterOutputs["contributionProfile"]["list"];
type ProfileDetail = NonNullable<
  RouterOutputs["contributionProfile"]["getById"]
>;

const profiles: ProfileList = [
  {
    id: 1,
    name: "Current Jobs",
    description: null,
    createdAt: "2026-01-04T00:00:00.000Z",
    activeFieldCount: 3,
    incompleteAccountCount: 0,
    summary: {
      combinedSalary: 185000,
      annualContributions: 31450,
      annualEmployerMatch: 6200,
    },
  },
  {
    id: 2,
    name: "Max Everything",
    description: "Both 401(k)s at the limit",
    createdAt: "2026-02-11T00:00:00.000Z",
    activeFieldCount: 3,
    incompleteAccountCount: 0,
    summary: {
      combinedSalary: 185000,
      annualContributions: 54000,
      annualEmployerMatch: 6200,
    },
  },
];

const account = (
  id: number,
  name: string,
  over: Partial<ProfileDetail["accountDetails"][number]>,
): ProfileDetail["accountDetails"][number] => ({
  id,
  accountType: "401k",
  subType: null,
  label: null,
  accountName: name,
  liveAccountName: name,
  personId: 1,
  taxTreatment: "pre_tax",
  parentCategory: "Retirement",
  liveMatchType: "none",
  liveMatchValue: null,
  liveMatchRate: null,
  liveMaxMatchPct: null,
  liveIsActive: true,
  liveIsPayroll: true,
  activeFields: null,
  isIncomplete: false,
  ...over,
});

function detail(id: number): ProfileDetail {
  const p = profiles.find((x) => x.id === id)!;
  const pct = id === 1 ? "8" : "15";
  return {
    id,
    name: p.name,
    description: p.description,
    notes: [],
    missing: [],
    createdAt: p.createdAt,
    contributionActiveFields: {
      contributionAccounts: {
        "11": {
          contributionMethod: "percent_of_salary",
          contributionValue: pct,
        },
        "12": {
          contributionMethod: "percent_of_salary",
          contributionValue: "6",
        },
        "13": { contributionMethod: "fixed_annual", contributionValue: "7000" },
      },
      deductions: { "21": { amountPerPeriod: "92.31" } },
    },
    accountDetails: [
      account(11, "Dana 401(k)", {
        liveMatchType: "percent_of_contribution",
        liveMatchValue: "50",
        liveMatchRate: "0.5",
        liveMaxMatchPct: "0.06",
        activeFields: {
          contributionMethod: "percent_of_salary",
          contributionValue: pct,
        },
      }),
      account(12, "Eli 403(b)", {
        accountType: "403b",
        personId: 2,
        activeFields: {
          contributionMethod: "percent_of_salary",
          contributionValue: "6",
        },
      }),
      account(13, "Dana Roth IRA", {
        accountType: "ira",
        taxTreatment: "tax_free",
        liveIsPayroll: false,
        activeFields: {
          contributionMethod: "fixed_annual",
          contributionValue: "7000",
        },
      }),
    ],
    deductionDetails: [
      {
        id: 21,
        jobId: 1,
        employerName: "Northwind Clinic",
        deductionName: "Dental",
        isPretax: true,
        ficaExempt: true,
        activeFields: { amountPerPeriod: "92.31" },
        isIncomplete: false,
      },
    ],
    resolved: { combinedSalary: 185000 },
  };
}

beforeEach(() => {
  resetTrpcMock();
  localStorage.clear();
  setQuery("contributionProfile.list", profiles);
  setQuery("contributionProfile.getById", (input) =>
    detail((input as { id: number }).id),
  );
  setQuery("settings.appSettings.list", [
    { key: SK_ACTIVE_CONTRIB_PROFILE_ID, value: 1 },
  ]);
  setQuery("paycheck.deductions.list", [
    {
      id: 21,
      jobId: 1,
      deductionName: "Dental",
      isPretax: true,
      ficaExempt: true,
    },
  ]);
  setQuery("jobs.list", [
    { id: 1, personId: 1, employerName: "Northwind Clinic" },
    { id: 2, personId: 2, employerName: "Harbor Schools" },
  ]);
  setQuery("settings.scenarios.list", []);
});

describe("ContributionProfileManager smoke", () => {
  it("lists every profile with its yearly figures and shows the active one", () => {
    renderManager();
    expect(screen.getAllByText("Current Jobs").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Max Everything").length).toBeGreaterThan(0);
    // Each row's yearly contributions, and the summary bar's figures for
    // the active profile.
    expect(document.body).toHaveTextContent(`${formatCurrency(54000)}/yr`);
    expect(document.body).toHaveTextContent(`${formatCurrency(31450)}/yr`);
    expect(document.body).toHaveTextContent(formatCurrency(6200));
    // The inline editor lists the profile's accounts.
    expect(screen.getByText("Dana 401(k)")).toBeInTheDocument();
    expect(screen.getByText("Eli 403(b)")).toBeInTheDocument();
    expect(screen.getByText("Dana Roth IRA")).toBeInTheDocument();
  });

  it("manager: activating another profile writes the active-profile setting", async () => {
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: "activate" }));
    await vi.waitFor(() =>
      expect(mutationCalls("contributionProfile.setActive")).toEqual([
        { id: 2 },
      ]),
    );
  });

  it("read-only panel: locked shows the values without inputs", () => {
    renderManager(true);
    expect(screen.getByText("Dana 401(k)")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Custom name...")).toBeNull();
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("inline editor: a new value commits on blur for that account only", () => {
    setMutationResult("contributionProfile.setAccountActiveFields", {
      limitWarning: null,
    });
    renderManager();
    const row = screen.getByText("Eli 403(b)").closest("tr")!;
    const value = within(row).getAllByRole("spinbutton")[0]!;
    expect(value).toHaveValue(6);
    fireEvent.change(value, { target: { value: "9" } });
    fireEvent.blur(value);
    expect(mutationCalls("contributionProfile.setAccountActiveFields")).toEqual(
      [
        {
          profileId: 1,
          accountId: 12,
          fields: { contributionValue: "9" },
          unset: [],
        },
      ],
    );
  });

  it("inline editor: the cap shows as a percent and saves as a rate; the match saves as typed", () => {
    setMutationResult("contributionProfile.setAccountActiveFields", {
      limitWarning: null,
    });
    renderManager();
    const row = screen.getByText("Dana 401(k)").closest("tr")!;
    const [, match, cap] = within(row).getAllByRole("spinbutton");
    // The account's own 50% match, capped at a stored 0.06.
    expect(match).toHaveValue(50);
    expect(cap).toHaveValue(6);
    // 1.1 / 100 is 0.011000000000000001 in floating point.
    fireEvent.change(cap!, { target: { value: "1.1" } });
    fireEvent.blur(cap!);
    fireEvent.change(match!, { target: { value: "40" } });
    fireEvent.blur(match!);
    expect(mutationCalls("contributionProfile.setAccountActiveFields")).toEqual(
      [
        {
          profileId: 1,
          accountId: 11,
          fields: { employerMaxMatchPct: "0.011" },
          unset: [],
        },
        {
          profileId: 1,
          accountId: 11,
          fields: { employerMatchValue: "40" },
          unset: [],
        },
      ],
    );
  });

  it("inline editor: the cap prefills from its rate's digits, and a cleared or unreadable one shows empty", () => {
    const capShown = (cap: unknown) => {
      const profile = detail(1);
      const own = profile.contributionActiveFields as {
        contributionAccounts: Record<string, Record<string, unknown>>;
      };
      own.contributionAccounts["11"]!["employerMaxMatchPct"] = cap;
      setQuery("contributionProfile.getById", () => profile);
      const { unmount } = renderManager();
      const row = screen.getByText("Dana 401(k)").closest("tr")!;
      const value = within(row).getByLabelText("Match Cap, Dana 401(k)");
      const shown = (value as HTMLInputElement).value;
      unmount();
      return shown;
    };
    // 0.07 * 100 is 7.000000000000001 in floating point.
    expect(capShown("0.07")).toBe("7");
    expect(capShown(null)).toBe("");
    expect(capShown("abc")).toBe("");
  });

  it("each editor names its row controls by column and account or deduction", () => {
    renderManager();
    for (const name of [
      "Custom name, Dana 401(k)",
      "Method, Dana 401(k)",
      "Value, Dana 401(k)",
      "Match Type, Dana 401(k)",
      "Employer Match, Dana 401(k)",
      "Match Cap, Dana 401(k)",
      "Deduction, Northwind Clinic",
      "Pretax, Dental",
      "Amount / Period, Dental",
    ])
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /new/i }));
    for (const name of [
      "Custom name, Eli 403(b)",
      "Method, Eli 403(b)",
      "Value, Eli 403(b)",
      "Match Type, Eli 403(b)",
      "Employer Match, Dana 401(k)",
      "Match Cap, Dana 401(k)",
      "Amount / Period, Dental",
    ])
      expect(screen.getByLabelText(name)).toBeInTheDocument();
  });

  it("new-profile editor: Create sends a match type, value and cap and a deduction amount", () => {
    setMutationResult("contributionProfile.create", { id: 3 });
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: /new/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g., Austin Relocation"), {
      target: { value: "Eli gets a match" },
    });
    // Eli's 403(b) has no match of its own: the profile gives it one.
    const row = screen.getByText("Eli 403(b)").closest("tr")!;
    fireEvent.change(within(row).getAllByRole("combobox")[1]!, {
      target: { value: "percent_of_contribution" },
    });
    const [value, match, cap] = within(row).getAllByRole("spinbutton");
    fireEvent.change(value!, { target: { value: "5" } });
    fireEvent.change(match!, { target: { value: "100" } });
    fireEvent.change(cap!, { target: { value: "1.1" } });
    const dental = screen.getByText("Dental").closest("tr")!;
    fireEvent.change(within(dental).getByRole("spinbutton"), {
      target: { value: "80" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    const [sent] = mutationCalls("contributionProfile.create") as {
      contributionActiveFields: Record<string, unknown>;
    }[];
    expect(sent!.contributionActiveFields).toEqual({
      contributionAccounts: {
        "12": {
          contributionValue: "5",
          contributionMethod: "percent_of_salary",
          employerMatchType: "percent_of_contribution",
          employerMatchValue: "100",
          employerMaxMatchPct: "0.011",
        },
      },
      deductions: { "21": { amountPerPeriod: "80" } },
    });
  });

  it("new-profile editor: Create sends the name and the values entered", () => {
    setMutationResult("contributionProfile.create", { id: 3 });
    renderManager();
    fireEvent.click(screen.getByRole("button", { name: /new/i }));
    const create = screen.getByRole("button", { name: "Create" });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("e.g., Austin Relocation"), {
      target: { value: "Part-time Eli" },
    });
    // The new profile starts from the first profile's accounts.
    const row = screen.getByText("Eli 403(b)").closest("tr")!;
    fireEvent.change(within(row).getAllByRole("spinbutton")[0]!, {
      target: { value: "3" },
    });
    fireEvent.click(create);
    const [sent] = mutationCalls("contributionProfile.create") as {
      name: string;
      contributionActiveFields: {
        contributionAccounts?: Record<string, Record<string, unknown>>;
      };
    }[];
    expect(sent!.name).toBe("Part-time Eli");
    expect(sent!.contributionActiveFields.contributionAccounts?.["12"]).toEqual(
      {
        contributionValue: "3",
        contributionMethod: "percent_of_salary",
      },
    );
  });
});
