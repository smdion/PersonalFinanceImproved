/** The decumulation year's growth, year-end state and rows, before its close. */
import { cleanupDust } from "../balance-deduction";
import { followDraws } from "../brokerage-basis";
import {
  buildIndividualYearBalances,
  clampIndividualBasis,
} from "../individual-accounts/reconcile";
import { yearAccountView } from "../individual-accounts/year-view";
import { credit } from "../individual-accounts/ledger";
import type { WorkMonthsSaving } from "./work-pay";
import { updatePerPersonTradBalance } from "./helpers";
import { settle } from "./settle";
import { growYear } from "./year-growth";
import { shareOfYearReturn } from "./stated-need";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";
import type { DecumulationFlow } from "./tax-year-settlement";
import type { decumulationPortfolioContributions } from "./portfolio-contributions";

/** Each part's money in that a decumulation year records: the Portfolio contributions reported,
 *  and with a split year's work-month credits, each kind kept as a working year keeps it. */
function recordedInflows(
  work: WorkMonthsSaving["credits"],
  reported: ReturnType<typeof decumulationPortfolioContributions>,
) {
  const { specs, overflow, ramp } = reported.byKind;
  const contribs = [specs, overflow, ramp].reduce(
    summed,
    new Map(work?.indContributions),
  );
  if (!work) return { contribs };
  return {
    contribs,
    match: work.indMatch,
    intentional: summed(work.indIntentional, specs),
    overflow: summed(work.indOverflow, overflow),
    ramp: summed(work.indRamp, ramp),
  };
}

/** `base` with `added` credited on top, key by key. */
function summed(
  base: Map<string, number> | undefined,
  added: Map<string, number>,
): Map<string, number> {
  const sum = new Map(base);
  for (const [key, amount] of added) credit(key, amount, [sum]);
  return sum;
}

/** Growth applied, next year's RMD base and strategy state set, dust
 *  cleared, then each account's row built. */
export function growYearToRows(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: Pick<DecumulationFlow, "drawn"> & {
    contributions: ReturnType<typeof decumulationPortfolioContributions>;
    saving: WorkMonthsSaving;
  },
) {
  const {
    holdsRealAccount,
    indAccounts: individualAccounts,
    indKey: individualKey,
    indParentCat: individualParentCategory,
  } = ctx;
  const { balances, spendingState } = state;
  const {
    indBalance: individualBalance,
    indBasis: individualBasis,
    brokBasis: brokerageBasis,
  } = state;
  const { eligibility } = thisYear;
  const { returnRate, planShare } = thisYear.setup;
  const {
    decumulationIndWithdrawal: individualWithdrawal,
    basisDraws,
    rothTaxSplit,
  } = flow.drawn;
  // The Portfolio contributions, reported only, are the last flow before
  // growth: nothing writes between them and here.
  settle(ctx, state, "decumulation.portfolioContributions");
  // Growth on each account (negatives at 0), for its months in the plan; the settle gives the totals
  const yearReturn = shareOfYearReturn(returnRate, planShare);
  const individualGrowth = growYear(ctx, state, yearReturn, true);
  settle(ctx, state, "decumulation.growth");

  // Update RMD tracking: year-end Traditional balance (after growth) for next year's RMD
  state.priorYearEndTradBalance = balances.preTax;
  // Update spending strategy state: prior year return + spending
  spendingState.priorYearReturn = returnRate;
  spendingState.priorYearSpending = state.projectedExpenses;
  // Each owner's RMD base is year-end, after growth — like the household's
  // above and accumulation's.
  updatePerPersonTradBalance(ctx, state);

  // Zero out rounding dust before the rows, so they read what the totals do
  followDraws(
    individualAccounts,
    individualKey,
    individualBalance,
    brokerageBasis,
    () =>
      cleanupDust(
        balances,
        individualAccounts,
        individualKey,
        individualBalance,
      ),
  );

  // Tracked Roth basis clamped to the balance before the row is built
  // (clampBasisToBalance): losses can leave basis above what's held.
  clampIndividualBasis(
    individualAccounts,
    individualKey,
    individualBasis,
    individualBalance,
  );

  // Each part's year record (decumulation), and the view the year states
  const records = buildIndividualYearBalances(
    individualAccounts,
    individualKey,
    individualBalance,
    individualParentCategory,
    "decumulation",
    {
      ...recordedInflows(flow.saving.credits, flow.contributions),
      growth: individualGrowth,
      withdrawal: individualWithdrawal,
      basis: individualBasis,
      draws: basisDraws,
      rothTax: rothTaxSplit.byKey,
      brokerageBasis,
    },
    eligibility,
  );
  const accountView = yearAccountView(
    individualAccounts,
    records,
    holdsRealAccount,
  );
  settle(ctx, state, "decumulation.beforeReconcile");
  return { accountView };
}
