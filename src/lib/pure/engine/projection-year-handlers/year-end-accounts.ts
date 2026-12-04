import { buildIndividualYearBalances } from "../individual-accounts/reconcile";
import { yearAccountView } from "../individual-accounts/year-view";
import { scopedBalances } from "../balance-utils";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import type { yearGapDraw } from "./goal-draws";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** The year's per-account rows and its year-end balances. */
export function closeYearAccounts(
  ctx: Pick<ProjectionContext, "holdsRealAccount">,
  indAccounts: ProjectionContext["indAccounts"],
  indKey: ProjectionContext["indKey"],
  indBalance: ProjectionLoopState["indBalance"],
  indParentCat: ProjectionContext["indParentCat"],
  indContributions: Map<string, number>,
  indMatch: Map<string, number>,
  indGrowth: Map<string, number>,
  indIntentional: Map<string, number>,
  indOverflow: Map<string, number>,
  indRamp: Map<string, number>,
  indBasis: ProjectionLoopState["indBasis"],
  brokBasis: ProjectionLoopState["brokBasis"],
  gapRun: ReturnType<typeof yearGapDraw>["gapRun"],
  balances: ProjectionLoopState["balances"],
) {
  const { holdsRealAccount } = ctx;
  // A gap year's draw maps (withdrawal, basis draws, Roth tax) and eligibility.
  const { eligibility, ...gapMaps } = gapRun?.accounts ?? {
    eligibility: undefined,
  };
  const records = buildIndividualYearBalances(
    indAccounts,
    indKey,
    indBalance,
    indParentCat,
    "accumulation",
    {
      contribs: indContributions,
      match: indMatch,
      growth: indGrowth,
      intentional: indIntentional,
      overflow: indOverflow,
      ramp: indRamp,
      basis: indBasis,
      brokerageBasis: brokBasis,
      ...gapMaps,
    },
    eligibility,
  );

  const { allAccountsBalance, retirementBalance } = scopedBalances(
    balances,
    computeNonRetirementExclusion(indAccounts, indBalance, indKey),
  );

  const accountView = yearAccountView(indAccounts, records, holdsRealAccount);
  return { accountView, allAccountsBalance, retirementBalance };
}
