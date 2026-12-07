/**
 * The contribution row's employer match: the inline figure and the text
 * read one match. A profile entry that sets only the percent type over a
 * dollar account holds the rate it read then; after the account's dollars
 * change, the figure and the text both show that rate, as the engine reads.
 * The row names an owner who isn't among the people as not found.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  AddContributionForm,
  ContributionRow,
} from "@/components/contributions/contribution-accounts-contrib-row";
import { expectLabelReachesControl } from "./label-click";
import type { ContribRow } from "@/components/contributions/contribution-accounts-types";
import {
  entryWithMergedRate,
  storedMatchRate,
} from "@/lib/pure/contributions/employer-match";
import { parseEmployerMatch } from "@/lib/pure/contributions/contribution-amount";

vi.mock("@/components/ui/help-tip", () => ({ HelpTip: () => null }));
vi.mock("@/components/contributions/roth-route-select", () => ({
  RothRouteSelect: () => null,
}));
vi.mock("@/components/contributions/contribution-accounts-inline", () => ({
  InlineText: ({
    label,
    value,
    onSave,
  }: {
    label: string;
    value: string;
    onSave: (value: string) => void;
  }) => (
    <>
      <span data-testid={`inline-${label}`}>{value}</span>
      <input
        aria-label={`edit ${label}`}
        onChange={(e) => onSave(e.target.value)}
      />
    </>
  ),
  InlineSelect: () => null,
}));

/** A dollar-matched account whose dollars were raised to $60 after the
 *  profile entry below read it as 40%. */
const account: ContribRow = {
  id: 7,
  jobId: 1,
  personId: 1,
  accountType: "401k",
  subType: null,
  label: null,
  parentCategory: "Retirement",
  taxTreatment: "pre_tax",
  employerMatchType: "dollar_match",
  employerMatchValue: "60",
  employerMatchRate: null,
  employerMaxMatchPct: "0.06",
  employerMatchTaxTreatment: "pre_tax",
  hsaCoverageType: null,
  autoMaximize: false,
  isActive: true,
  ownership: "individual",
  performanceAccountId: null,
  targetAnnual: null,
  allocationPriority: 0,
  notes: null,
  isPayrollDeducted: null,
  priorYearContribAmount: "0",
  priorYearContribYear: null,
};

const entry = {
  contributionValue: "6",
  employerMatchType: "percent_of_contribution",
  employerMatchRate: "0.4",
};

describe("the contribution row's match", () => {
  it("shows the same match in its figure and its text, the one the engine reads", () => {
    render(
      <ContributionRow
        contrib={account}
        people={[{ id: 1, name: "Invented Saver" }]}
        jobs={[{ id: 1, employerName: "TestCo" }]}
        accountTypeOptions={[]}
        activeProfileName="Plan A"
        activeProfileFields={entry}
        onUpdate={vi.fn()}
      />,
    );
    expect(screen.getByText(/40% of 6\.00% match/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Edit"));
    expect(screen.getByTestId("inline-Match %").textContent).toBe("40");

    const merged = { ...account, ...entryWithMergedRate(account, entry) };
    expect(
      parseEmployerMatch(
        merged.employerMatchType,
        Number(merged.employerMatchValue),
        Number(merged.employerMaxMatchPct),
        storedMatchRate(merged.employerMatchRate),
      ),
    ).toMatchObject({ kind: "percent_of_contribution", rate: 0.4 });
  });
});

describe("the contribution row's match cap", () => {
  it("shows a stored cap rate as its whole percent", () => {
    render(
      <ContributionRow
        contrib={{
          ...account,
          employerMatchType: "percent_of_contribution",
          employerMaxMatchPct: "0.07",
        }}
        people={[{ id: 1, name: "Invented Saver" }]}
        jobs={[{ id: 1, employerName: "TestCo" }]}
        accountTypeOptions={[]}
        activeProfileName={null}
        activeProfileFields={null}
        onUpdate={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("Edit"));
    expect(screen.getByTestId("inline-Match Cap %").textContent).toBe("7");
  });

  it("saves a typed cap as its rate's digits", () => {
    const onUpdate = vi.fn();
    render(
      <ContributionRow
        contrib={{ ...account, employerMatchType: "percent_of_contribution" }}
        people={[{ id: 1, name: "Invented Saver" }]}
        jobs={[{ id: 1, employerName: "TestCo" }]}
        accountTypeOptions={[]}
        activeProfileName={null}
        activeProfileFields={null}
        onUpdate={onUpdate}
      />,
    );
    fireEvent.click(screen.getByText("Edit"));
    // 1.1 / 100 is 0.011000000000000001 in floating point.
    fireEvent.change(screen.getByLabelText("edit Match Cap %"), {
      target: { value: "1.1" },
    });
    expect(onUpdate).toHaveBeenCalledWith({ employerMaxMatchPct: "0.011" });
  });
});

describe("the new contribution form's match cap", () => {
  it("saves a typed cap as its rate's digits", () => {
    const onSave = vi.fn();
    render(
      <AddContributionForm
        accountType="401k"
        parentCategory="Retirement"
        performanceAccountId={1}
        ownerPersonId={1}
        people={[{ id: 1, name: "Alex" }]}
        jobs={[{ id: 1, employerName: "Acme" }]}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Match Type"), {
      target: { value: "percent_of_contribution" },
    });
    fireEvent.change(screen.getByLabelText("Max Match %"), {
      target: { value: "1.1" },
    });
    fireEvent.click(screen.getByText("Create"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ employerMaxMatchPct: "0.011" }),
    );
  });
});

describe("the contribution row's owner", () => {
  it("names an owner who isn't among the people as not found", () => {
    render(
      <ContributionRow
        contrib={{ ...account, personId: 99 }}
        people={[{ id: 1, name: "Invented Saver" }]}
        jobs={[{ id: 1, employerName: "TestCo" }]}
        accountTypeOptions={[]}
        activeProfileName={null}
        activeProfileFields={null}
        onUpdate={vi.fn()}
      />,
    );
    expect(screen.getByText("Owner not found")).toBeInTheDocument();
  });
});

describe("the new contribution form's labels", () => {
  it("clicking a label reaches its field", () => {
    render(
      <AddContributionForm
        accountType="401k"
        parentCategory="Retirement"
        performanceAccountId={1}
        ownerPersonId={1}
        people={[{ id: 1, name: "Alex" }]}
        jobs={[{ id: 1, employerName: "Acme" }]}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    for (const name of ["Owner", "Job", "Tax Treatment", "Match Type"])
      expectLabelReachesControl(name);
  });
});
