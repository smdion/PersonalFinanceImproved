/** The decumulation year's growth, year-end state and rows, before its close. */
import { cleanupDust } from "../balance-deduction";
import { followDraws } from "../brokerage-basis";
import {
  buildIndividualYearBalances,
  clampIndividualBasis,
} from "../individual-accounts/reconcile";
import { yearAccountView } from "../individual-accounts/year-view";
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

/** Growth applied, next year's RMD base and strategy state set, dust
 *  cleared, then each account's row built. */
export function growYearToRows(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: Pick<DecumulationFlow, "drawn"> & {
    contributions: ReturnType<typeof decumulationPortfolioContributions>;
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
  const { decumContributionByAccount: contributionByAccount } =
    flow.contributions;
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

  // The Portfolio contributions passed in, if any.
  const individualContributions =
    contributionByAccount.size > 0 ? contributionByAccount : undefined;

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
      contribs: individualContributions,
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
