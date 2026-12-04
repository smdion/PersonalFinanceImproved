/**
 * Shared helpers used by both accumulation-year and decumulation-year handlers.
 */
import { isPreTaxType, isRetirementMoney } from "../../../config/account-types";
import type { IndividualAccountInput } from "../../accounts/account-balances.types";
import { projectedSeparationYear } from "../../accounts/separation-year";
import { rmdOwnerOf } from "../rmd-enforcement";
import type { ProjectionContext, ProjectionLoopState } from "./types";
import {
  resolveAccumulationConfig,
  resolveDecumulationConfig,
} from "../override-resolution";
import type { LumpSum } from "../types/year-overrides";
import type {
  EngineAccumulationYear,
  EngineDecumulationYear,
} from "../types/projection-result";

/** The year's lump sums in its phase's list: exact year, never sticky. */
function yearLumpSums(
  overrides: readonly { year: number; lumpSums?: LumpSum[] }[],
  year: number,
): LumpSum[] {
  return overrides.flatMap((o) => (o.year === year ? (o.lumpSums ?? []) : []));
}

/** A working year's config: its resolved settings and the year's lump sums. */
export function accumulationYearConfig(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  year: number,
): EngineAccumulationYear["config"] {
  const { accumulationDefaults } = state;
  return {
    ...resolveAccumulationConfig(
      year,
      accumulationDefaults,
      ctx.sortedAccOverrides,
    ),
    lumpSums: yearLumpSums(ctx.sortedAccOverrides, year),
  };
}

/** A retirement year's config: its resolved settings and the year's lump sums. */
export function decumulationYearConfig(
  ctx: ProjectionContext,
  year: number,
): EngineDecumulationYear["config"] {
  const { decumulationDefaults } = ctx.input;
  return {
    ...resolveDecumulationConfig(
      year,
      decumulationDefaults,
      ctx.sortedDecumulationOverrides,
    ),
    lumpSums: yearLumpSums(ctx.sortedDecumulationOverrides, year),
  };
}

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

/** Whether a part owes its owner's RMD in `year`: a still-working employer plan waits for the
 *  owner's separation year and owes from it (IRC 401(a)(9)(C)(i)(II)); an IRA never waits. With
 *  no separation year known, the owner separates in the year asked about, as Rule of 55 reads it. */
export function owesRmdIn(
  ia: Pick<IndividualAccountInput, "ruleOf55" | "ownerRetirementYear">,
  year: number,
): boolean {
  const separation = projectedSeparationYear(
    ia.ruleOf55 ?? null,
    ia.ownerRetirementYear,
  );
  return separation === null || year >= separation;
}

/** An owner's Traditional parts that owe their RMD in `year`, over the parts `counts` keeps (all
 *  of them unless given): the RMD's base, its parent split, its debits and its pins read them. */
export function ownerRmdParts(
  ctx: ProjectionContext,
  personId: number,
  year: number,
  counts: (ia: IndividualAccountInput) => boolean = () => true,
): IndividualAccountInput[] {
  return ctx.indAccounts.filter(
    (ia) =>
      rmdOwnerOf(ia, ctx.primaryPersonId) === personId &&
      isPreTaxType(ia.taxType) &&
      owesRmdIn(ia, year) &&
      counts(ia),
  );
}

/** An owner's prior year-end Traditional balance, over their parts that owe an RMD in `year`
 *  and `counts` keeps (`ownerRmdParts`). */
export function ownerPriorYearEndTrad(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  personId: number,
  year: number,
  counts?: (ia: IndividualAccountInput) => boolean,
): number {
  let total = 0;
  for (const ia of ownerRmdParts(ctx, personId, year, counts)) {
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
