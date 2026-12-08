import type { useBudgetProfilesList } from "@/lib/hooks/use-budget-profiles-list";
import type { RouterOutputs } from "@/lib/trpc";
import type { useSandboxState } from "./use-what-if-sandbox";
import { HelpTip } from "@/components/ui/help-tip";
import { ProfilePicker } from "./what-if-profile-picker";
import type { Dispatch, ReactNode, SetStateAction } from "react";

export type WhatIfPickersProps = {
  budgetId: number | null;
  budgetProfiles: ReturnType<typeof useBudgetProfilesList>["data"];
  contribId: number | null;
  contributionProfiles:
    RouterOutputs["contributionProfile"]["list"] | undefined;
  salaryId: number | null;
  salaryProfiles: RouterOutputs["salaryProfile"]["list"] | undefined;
  sandbox: ReturnType<typeof useSandboxState>;
  setPickedBudgetId: Dispatch<SetStateAction<number | null>>;
  setPickedContributionId: Dispatch<SetStateAction<number | null>>;
  setPickedSalaryId: Dispatch<SetStateAction<number | null>>;
  /** The Tax Year chips (`TaxYearChips`), once the paycheck has loaded. */
  taxYearChips: ReactNode;
};

export function WhatIfPickers({
  budgetId,
  budgetProfiles,
  contribId,
  contributionProfiles,
  salaryId,
  salaryProfiles,
  sandbox,
  setPickedBudgetId,
  setPickedContributionId,
  setPickedSalaryId,
  taxYearChips,
}: WhatIfPickersProps) {
  return (
    <div className="border-default bg-surface-sunken/40 rounded-lg border px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-muted text-xs font-semibold tracking-wide uppercase">
          Starting point
          <HelpTip text="Nothing on this tab changes what's active for your household. Pick any combination of profiles, edit salary/bonus and budget amounts to preview them, then use Duplicate Profile or Save as Plan below if you want to keep it." />
        </span>
        <ProfilePicker
          label="Salary"
          value={salaryId}
          options={salaryProfiles ?? []}
          onChange={setPickedSalaryId}
        />
        <ProfilePicker
          label="Contribution"
          value={contribId}
          options={contributionProfiles ?? []}
          onChange={setPickedContributionId}
        />
        <ProfilePicker
          label="Budget"
          value={budgetId}
          options={budgetProfiles ?? []}
          onChange={setPickedBudgetId}
        />
        {taxYearChips}
        {sandbox.hasEdits && (
          <button
            type="button"
            onClick={sandbox.resetSandbox}
            className="text-caption text-faint ml-auto hover:text-red-600"
          >
            Reset sandbox
          </button>
        )}
      </div>
    </div>
  );
}
