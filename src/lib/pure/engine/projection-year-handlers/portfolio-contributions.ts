/** The decumulation year's Portfolio contributions, reported only. */
import { roundToCents } from "../../../utils/math";
import { MAX_BROKERAGE_RAMP_YEARS } from "../../../constants";
import { rowLimitGrowth } from "../contribution-projection";
import { rampBrokerages } from "../../accounts/brokerage-ramp";
import {
  creditWhole,
  equalShares,
  inflowShares,
} from "../individual-accounts/part-weights";
import {
  decumulationSpecContributions,
  type RetiredMonths,
} from "./decumulation-spec-contributions";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** Contributions that continue into retirement and the brokerage ramp, per account: shown on
 *  the Portfolio page, never added to balances; each row for the year's retired months. */
export function decumulationPortfolioContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  months: RetiredMonths,
) {
  const { input } = ctx;
  // Read-only: never added to balances (parentCategory sets the boundary).
  const { brokerageContributionRamp } = input;
  const { yearIndex } = months;
  const lgf = rowLimitGrowth(input, input.asOfDate.getFullYear() + yearIndex);
  const rampByPart = new Map<string, number>();
  const reported = decumulationSpecContributions(ctx, state, { lgf, months });
  let decumBrokerageContribution = reported.total;
  // Portfolio contribution ramp (report-only — not applied to balances)
  const rampYear = Math.min(yearIndex, MAX_BROKERAGE_RAMP_YEARS);
  const decumRampAmount =
    (brokerageContributionRamp ?? 0) > 0 && yearIndex > 0
      ? roundToCents(brokerageContributionRamp! * rampYear)
      : 0;
  if (decumRampAmount > 0) {
    decumBrokerageContribution += decumRampAmount;
    // The ramp spread over the Portfolio brokerages by balance, as
    // accumulation does.
    const rampAccounts = rampBrokerages(ctx.indAccounts);
    const shares = inflowShares(
      rampAccounts.map((ia) => state.indBalance.get(ctx.indKey(ia)) ?? 0),
      equalShares(rampAccounts.length),
    );
    const raw = shares.map((s) => decumRampAmount * s);
    creditWhole(rampAccounts.map(ctx.indKey), decumRampAmount, raw, [
      rampByPart,
    ]);
  }

  return {
    decumBrokerageContribution,
    decumRampAmount,
    byKind: { ...reported.byKind, ramp: rampByPart },
  };
}
