/**
 * Shared helpers used by both accumulation-year and decumulation-year handlers.
 */
import { isPreTaxType, isRetirementMoney } from "../../../config/account-types";
import type { IndividualAccountInput } from "../../accounts/account-balances.types";
import { rmdOwnerOf } from "../rmd-enforcement";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** Each owner takes their own RMD: a real account and someone's RMD age. */
export function perOwnerRmds(ctx: ProjectionContext): boolean {
  return ctx.holdsRealAccount && ctx.rmdStartAgeByPerson.size > 0;
}

/** A Traditional part held as Retirement money: conversions move it, and its owner's RMD share
 *  is routed with the draw. */
export function isRetirementTraditional(
  ia: Pick<IndividualAccountInput, "taxType" | "parentCategory">,
): boolean {
  return isPreTaxType(ia.taxType) && isRetirementMoney(ia.parentCategory);
}

/** Each owned Traditional part's balance in `balances`, by part key: the
 *  next year's per-owner RMD base. Empty when owners don't take their own. */
export function yearEndTradByPart(
  ctx: ProjectionContext,
  balances: ReadonlyMap<string, number>,
): Map<string, number> {
  const byPart = new Map<string, number>();
  if (!perOwnerRmds(ctx)) return byPart;
  for (const ia of ctx.indAccounts) {
    if (rmdOwnerOf(ia, ctx.primaryPersonId) == null) continue;
    if (!isPreTaxType(ia.taxType)) continue;
    const k = ctx.indKey(ia);
    byPart.set(k, balances.get(k) ?? 0);
  }
  return byPart;
}

/** An owner's prior year-end Traditional balance, over the parts `counts` keeps (all of them
 *  unless given). */
export function ownerPriorYearEndTrad(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  personId: number,
  counts: (ia: IndividualAccountInput) => boolean = () => true,
): number {
  let total = 0;
  for (const ia of ctx.indAccounts) {
    if (rmdOwnerOf(ia, ctx.primaryPersonId) !== personId || !counts(ia))
      continue;
    const balance = state.priorYearEndTradByPart.get(ctx.indKey(ia));
    if (balance !== undefined) total += balance;
  }
  return total;
}

/** Records the year-end Traditional balance by part, once the year's
 *  balances settle, for the next year's per-owner RMD. */
export function updatePerPersonTradBalance(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
): void {
  state.priorYearEndTradByPart = yearEndTradByPart(ctx, state.indBalance);
}
