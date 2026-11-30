import { followInflows } from "../brokerage-basis";
import type { AccumulationSlot } from "../types/routing";
import { roundToCents, sumBy, safeDivide } from "../../../utils/math";
import { isOverflowTarget } from "../../../config/account-types";
import { OVERFLOW_TOLERANCE } from "../../../constants";
import type { resolveAccumulationConfig } from "../override-resolution";
import { overflowTotal, retirementOverflow } from "../overflow-by-parent";
import type { OverflowByParent } from "../overflow-by-parent";
import { distributeContributions } from "../individual-accounts/contributions";
import { accrueIndividualBasis } from "../individual-accounts/ledger";
import { applyLumpSums } from "./lump-sum";
import type {
  yearContributionTarget,
  yearZeroBasis,
} from "./contribution-target";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** The year's contribution totals and the overflow to brokerage. */
export function yearContributionTotals(
  slots: AccumulationSlot[],
  useRealContributions: ReturnType<
    typeof yearZeroBasis
  >["useRealContributions"],
  contributionSpecs: ProjectionLoopState["contributionSpecs"],
  specOverflow: OverflowByParent,
  state: ProjectionLoopState,
  projectedSalary: number,
  currentSalary: number,
  TAX_ADVANTAGED: ProjectionContext["TAX_ADVANTAGED"],
  year: number,
  age: number,
) {
  const totalEmployee = roundToCents(sumBy(slots, (s) => s.employeeContrib));
  const totalEmployer = roundToCents(sumBy(slots, (s) => s.employerMatch));
  const totalRoth = roundToCents(sumBy(slots, (s) => s.rothContrib));
  const totalTraditional = roundToCents(
    sumBy(slots, (s) => s.traditionalContrib),
  );
  // Overflow is only what spilled past the IRS caps to brokerage: none in
  // year 0 (its brokerage is intentional), the specs' cap spillover, or the
  // blended rate's brokerage less the base year's intentional amount.
  let overflow = retirementOverflow(0);
  if (useRealContributions) {
    // Year 0's brokerage is intentional: no overflow.
  } else if (contributionSpecs && contributionSpecs.length > 0) {
    if (overflowTotal(specOverflow) >= OVERFLOW_TOLERANCE)
      overflow = specOverflow;
  } else {
    const brokerageContribution =
      slots.find((s) => isOverflowTarget(s.category))?.employeeContrib ?? 0;
    // Base year brokerage is intentional; scale proportionally with salary
    // (no specs here, so nothing says whose it is: the household's pay).
    const baseIntentional = state.activeBaseYearContributions?.brokerage ?? 0;
    const salaryScale = safeDivide(projectedSalary, currentSalary, 1);
    const intentional = roundToCents(baseIntentional * salaryScale);
    const raw = Math.max(0, roundToCents(brokerageContribution - intentional));
    overflow = retirementOverflow(raw < OVERFLOW_TOLERANCE ? 0 : raw);
  }
  const totalTaxAdvSpace = roundToCents(
    slots
      .filter((s) => TAX_ADVANTAGED.has(s.category))
      .reduce((s, sl) => s + sl.irsLimit, 0),
  );

  // Track first overflow
  if (overflowTotal(overflow) > 0 && state.firstOverflowYear === null) {
    state.firstOverflowYear = year;
    state.firstOverflowAge = age;
    state.firstOverflowAmount = overflowTotal(overflow);
  }

  return {
    totalEmployee,
    totalEmployer,
    totalRoth,
    totalTraditional,
    overflow,
    totalTaxAdvSpace,
  };
}

/** The year's lump sums (one-time injections, not subject to IRS limits)
 *  credited to their account parts: cash in, so new basis in a brokerage
 *  account. The contributions' parts follow in distributeYearContributions. */
export function creditYearLumpSums(
  config: ReturnType<typeof resolveAccumulationConfig>,
  ctx: ProjectionContext,
  state: ProjectionLoopState,
) {
  const { indAccounts, indKey } = ctx;
  followInflows(indAccounts, indKey, state.indBalance, state.brokBasis, () =>
    applyLumpSums(config.lumpSums, ctx, state),
  );
}

/** The year's contributions, match, overflow and ramp, spread to each account. */
export function distributeYearContributions(
  contributionSpecs: ProjectionLoopState["contributionSpecs"],
  keptShares: readonly number[],
  indAccounts: ProjectionContext["indAccounts"],
  indKey: ProjectionContext["indKey"],
  indBalance: ProjectionLoopState["indBalance"],
  brokBasis: ProjectionLoopState["brokBasis"],
  slots: AccumulationSlot[],
  indParentCat: ProjectionContext["indParentCat"],
  specToAccount: ProjectionLoopState["specToAccount"],
  accountsWithSpecs: ProjectionLoopState["accountsWithSpecs"],
  projectedSalary: number,
  currentSalary: number,
  personPay: ReturnType<typeof yearContributionTarget>["personPay"],
  limitGrowthRate: number,
  yearIndex: number,
  proRate: number,
  useRealContributions: boolean,
  overflow: OverflowByParent,
  rampAmount: number,
  activeEmployerMatchByParentCat: ProjectionLoopState["activeEmployerMatchByParentCat"],
  indBasis: ProjectionLoopState["indBasis"],
) {
  // Contributions, match, overflow and the ramp are cash in: new basis.
  // With no specs, every slot is one no spec claims (unclaimedSlot).
  const { indContributions, indMatch, indIntentional, indOverflow, indRamp } =
    followInflows(indAccounts, indKey, indBalance, brokBasis, () =>
      distributeContributions({
        slots,
        contributionSpecs: contributionSpecs ?? [],
        keptShares,
        indAccounts,
        indKey,
        indBalance,
        indParentCat,
        specToAccount,
        accountsWithSpecs,
        projectedSalary,
        currentSalary,
        personPay,
        limitGrowthRate,
        yearIndex,
        proRate,
        useRealContributions,
        overflow,
        rampAmount,
        employerMatchByParentCat: activeEmployerMatchByParentCat,
      }),
    );
  // Tracked Roth basis grows by this year's contribution, which excludes
  // employer match (roth-basis-tracking.ts's docblock says why).
  accrueIndividualBasis(indAccounts, indKey, indBasis, indContributions);

  return { indContributions, indMatch, indIntentional, indOverflow, indRamp };
}
