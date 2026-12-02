/** The tax-settlement stage: the year's tax priced, its draws settled, its
 *  conversion, then the year re-priced, in today's order (UD-04, UD-08). */
import {
  priceYearTax,
  pricedYearParts,
  settleYearDraws,
  yearRothConversion,
  type DecumulationFlow,
} from "./tax-year-settlement";
import { repriceConversionYear } from "./conversion-year-reprice";
import { settle as settleAt } from "./settle";
import { reinvestExcess } from "../balance-deduction";
import { roundToCents } from "../../../utils/math";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The year's tax settled from its routed draws (tax-year-settlement.ts),
 *  then re-priced after the conversion (conversion-year-reprice.ts). */
export function settleYearTax(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  flow: Pick<DecumulationFlow, "need" | "route" | "rmd" | "drawn">,
) {
  const { need, route, rmd } = flow;
  const priced = priceYearTax(ctx, state, thisYear, flow);
  const parts = pricedYearParts(state, { need, route, rmd, priced });

  const settled = { ...flow, priced, parts };
  const settle = settleYearDraws(ctx, state, thisYear, settled);
  settleAt(ctx, state, "decumulation.draws");
  const conversion = yearRothConversion(ctx, state, thisYear, settled);
  settleAt(ctx, state, "decumulation.conversion");
  const repriced = repriceConversionYear(ctx, thisYear, {
    rmd,
    priced,
    parts,
    conversion,
  });
  return { priced, parts, settle, conversion, repriced };
}

/** Social Security's excess, reinvested once the year's charges are final:
 *  less what an on-top IRMAA charge the need left out took of it. The row's
 *  `reinvested` is the RMD's part and this one. */
export function reinvestYearSurplus(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  settled: { rmd: number; socialSecurity: number; rmdReinvested: number },
  { irmaaPayment }: { irmaaPayment: { paidOutsideNeed: number } },
) {
  // A withdrawal-sized year's charge is also "outside the need" (yearExcess took
  // it already), but such a year has no Social Security surplus to take it from.
  const socialSecurityExcessAmount = reinvestExcess(
    Math.max(0, settled.socialSecurity - irmaaPayment.paidOutsideNeed),
    ctx.indAccounts,
    state.indBalance,
    ctx.indKey,
    state.brokBasis,
  );
  settleAt(ctx, state, "decumulation.surplus");
  return {
    reinvested: roundToCents(
      settled.rmdReinvested + socialSecurityExcessAmount,
    ),
    // The row's fields; Social Security's only when it has one.
    rmdExcessAmount: settled.rmd,
    ...(socialSecurityExcessAmount > 0 ? { socialSecurityExcessAmount } : {}),
  };
}
