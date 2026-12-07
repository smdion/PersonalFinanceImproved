/**
 * The contribution account form's match cap: a stored cap rate prefills as
 * its whole percent, read from the rate's digits (0.07 shows 7, not
 * 7.000000000000001), whether the form opens on a row or reuses one. A
 * typed cap saves as its rate the same way (1.1 saves 0.011).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  ContributionAccountForm,
  type ContribAccountFormValues,
} from "@/components/contributions/contrib-account-form";
import { TooltipProvider } from "@/components/ui/tooltip";

/** A Roth row at the same institution, its cap 7%: offered for reuse. */
const existing = vi.hoisted(() => ({
  id: 9,
  personId: 1,
  jobId: 1,
  accountType: "401k",
  parentCategory: "Retirement",
  performanceAccountId: 3,
  label: null,
  subType: null,
  taxTreatment: "tax_free",
  employerMatchType: "percent_of_contribution",
  employerMatchValue: "50",
  employerMatchRate: "0.5",
  employerMaxMatchPct: "0.07",
  employerMatchTaxTreatment: "pre_tax",
  hsaCoverageType: null,
  autoMaximize: false,
  isActive: true,
  ownership: "individual",
  targetAnnual: null,
  allocationPriority: 0,
  notes: null,
  isPayrollDeducted: null,
}));

vi.mock("@/lib/trpc", () => {
  const query = (data: unknown) => ({ useQuery: () => ({ data }) });
  return {
    trpc: {
      people: { list: query([{ id: 1, name: "Invented Saver" }]) },
      jobs: { list: query([{ id: 1, employerName: "TestCo" }]) },
      contribution: { accounts: { list: query([existing]) } },
      contributionProfile: { getComparisonData: query({ profiles: [] }) },
    },
  };
});
vi.mock("@/components/contributions/institution-picker", () => ({
  InstitutionPicker: () => null,
}));

const percentRow: Partial<ContribAccountFormValues> = {
  accountType: "401k",
  personId: 1,
  performanceAccountId: 3,
  employerMatchType: "percent_of_contribution",
  employerMatchValue: "50",
};

function renderForm(initialValues: Partial<ContribAccountFormValues>) {
  const onSave = vi.fn();
  render(
    <TooltipProvider>
      <ContributionAccountForm
        initialValues={initialValues}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    </TooltipProvider>,
  );
  return { onSave, cap: () => screen.getByLabelText("Match Cap %") };
}

describe("the contribution account form's match cap", () => {
  it("prefills a stored cap rate as its whole percent", () => {
    const { cap } = renderForm({ ...percentRow, employerMaxMatchPct: "0.07" });
    expect(cap()).toHaveValue(7);
  });

  it("prefills empty for a cap that isn't set", () => {
    const { cap } = renderForm({ ...percentRow, employerMaxMatchPct: null });
    expect(cap()).toHaveValue(null);
  });

  it("saves a typed cap as its rate's digits", () => {
    const { onSave, cap } = renderForm(percentRow);
    // 1.1 / 100 is 0.011000000000000001 in floating point.
    fireEvent.change(cap(), { target: { value: "1.1" } });
    fireEvent.click(screen.getByText("Create Account"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ employerMaxMatchPct: "0.011" }),
    );
  });

  it("prefills the cap of an existing account it reuses", () => {
    const { cap } = renderForm({ ...percentRow, employerMaxMatchPct: null });
    fireEvent.click(screen.getByText("Use this account"));
    expect(cap()).toHaveValue(7);
  });
});
