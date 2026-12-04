/** A decumulation year's Portfolio specs that continue into retirement, reported only. */
import { roundToCents, safeDivide } from "../../../utils/math";
import {
  buildCategoryRecord,
  isRetirementMoney,
  isRetirementParent,
} from "../../../config/account-types";
import {
  asConfigured,
  partYearOf,
  projectSpecAmount,
} from "../contribution-projection";
import { capSpecMoney, yearCapContext, type YearCapRun } from "../spec-routing";
import type { ContributionSpec } from "../types/contribution-spec";
import { overflowByParent, overflowTotal } from "../overflow-by-parent";
import { creditOverflow } from "../individual-accounts/overflow-credits";
import { specKeyOf } from "../individual-accounts/ledger";
import { creditSpecParts } from "../individual-accounts/spec-accounts";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** A split year's work part as its retired months read it: its specs, what it held of each one's
 *  capped money (`held`, in spec order) and the year's cap run. */
export type WorkPartCaps = {
  specs: readonly ContributionSpec[];
  held: readonly number[];
  capRun: YearCapRun;
};

/** A retirement year's retired months: the plan's year index, the share of the year they are
 *  (`spendingShare`) and the year's work part, when it has work months. */
export type RetiredMonths = {
  yearIndex: number;
  spendingShare: number;
  workPart?: WorkPartCaps;
};

/** A continuing row's yearly money in retirement, as configured: with no wages, a row that follows
 *  pay grows with the limits. */
const retiredYearMoney = (spec: ContributionSpec, lgf: number) =>
  projectSpecAmount(asConfigured(spec), {
    projectedSalary: lgf,
    salaryBase: 1,
    limitGrowthFactor: lgf,
  });

/** The year's rows, their yearly money as configured and what the work part held of each: its
 *  rows, each continuing spec whole at its money in retirement (an earner away has theirs zeroed
 *  there); with no work months, the continuing specs alone. No compensation bar holds them. */
function yearRows(
  ctx: ProjectionContext,
  reported: readonly ContributionSpec[],
  { yearIndex, workPart }: RetiredMonths,
  lgf: number,
) {
  if (workPart) {
    const whole = new Map(reported.map((s) => [s.contributionAccountId, s]));
    const { amounts, year: cap } = workPart.capRun;
    const rows = workPart.specs.map(
      (s) => whole.get(s.contributionAccountId) ?? s,
    );
    const worked = rows.map((s) => projectSpecAmount(asConfigured(s), amounts));
    const money = rows.map((s, i) =>
      whole.has(s.contributionAccountId)
        ? retiredYearMoney(s, lgf)
        : worked[i]!,
    );
    // What the work part held, in the money the retired months size the row in.
    const held = workPart.held.map(
      (h, i) => h * safeDivide(money[i]!, worked[i]!, 0),
    );
    const year = { ...cap, wagesByPerson: null };
    return { rows, money, held, year };
  }
  const { irsLimitCaps, asOfDate } = ctx.input;
  const year = {
    ctx: yearCapContext(irsLimitCaps, asOfDate.getFullYear() + yearIndex, lgf),
    people: irsLimitCaps.people,
    employerMatch: buildCategoryRecord(() => 0),
    wagesByPerson: null,
  };
  const held = reported.map(() => 0);
  const money = reported.map((s) => retiredYearMoney(s, lgf));
  return { rows: reported, money, held, year };
}

/** The share of year 0 a spec paid before the plan: its checks paid by the as-of day, else the
 *  months before it. */
function shareBeforePlan(
  spec: ContributionSpec,
  year: number,
  firstYearFraction: number,
): number {
  const entry = partYearOf(spec, year);
  if (!entry) return 1 - firstYearFraction;
  if (entry.paid === undefined)
    throw new Error(`${year}: ${spec.name}'s checks entry has no checks paid`);
  return entry.paid;
}

/** Each continuing spec's money in the retired months (`held`): what is left of its capped money
 *  for the year after what it held before them (year 0's before the plan, then the work part's), at
 *  most its configured money over them; the rest of that is over the limits (`over`). */
function retiredMoney(
  ctx: ProjectionContext,
  reported: readonly ContributionSpec[],
  months: RetiredMonths,
  lgf: number,
) {
  const { yearIndex, spendingShare: share } = months;
  const year = ctx.input.asOfDate.getFullYear() + yearIndex;
  const rows = yearRows(ctx, reported, months, lgf);
  const caps = capSpecMoney(rows.rows, rows.money, rows.year).capped;
  return reported.map((spec) => {
    const i = rows.rows.findIndex(
      (r) => r.contributionAccountId === spec.contributionAccountId,
    );
    if (i < 0)
      throw new Error(`${year}: ${spec.name} isn't in the year's rows`);
    const { cappedAnnual, annual } = caps[i]!;
    const before =
      yearIndex === 0 ? shareBeforePlan(spec, year, ctx.firstYearFraction) : 0;
    const heldBefore = Math.min(cappedAnnual, annual * before) + rows.held[i]!;
    const left = Math.min(annual * share, cappedAnnual - heldBefore);
    const held = roundToCents(Math.max(0, left));
    return { held, over: Math.max(0, roundToCents(annual * share - held)) };
  });
}

/**
 * The year's retired months, each continuing Portfolio spec's capped money to its parts (`specs`),
 * and its money over the limits to the Portfolio brokerages as a working year's overflow
 * (`overflow`): on scratch balances, never added to balances. `total` is all of it.
 */
export function decumulationSpecContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  { lgf, months }: { lgf: number; months: RetiredMonths },
) {
  const byKind = {
    specs: new Map<string, number>(),
    overflow: new Map<string, number>(),
  };
  const specs = (state.contributionSpecs ?? []).filter(
    (s) =>
      !isRetirementMoney(s.parentCategory) &&
      s.retirementBehavior === "continues_after_retirement" &&
      s.method !== "percent_of_salary",
  );
  if (specs.length === 0) return { total: 0, byKind };
  const money = retiredMoney(ctx, specs, months, lgf);
  let total = 0;
  for (const [i, spec] of specs.entries()) {
    const amount = money[i]!.held;
    if (amount <= 0) continue;
    total += amount;
    // The spec's parts, as accumulation pays them.
    const parts = state.specToAccount.get(specKeyOf(spec));
    if (parts)
      creditSpecParts({ ...ctx, ...state }, parts, amount, [byKind.specs]);
  }
  const overflow = overflowByParent((parent) =>
    isRetirementParent(parent) ? 0 : money.reduce((sum, m) => sum + m.over, 0),
  );
  if (overflowTotal(overflow) <= 0) return { total, byKind };
  const ledger = {
    ...ctx,
    ...state,
    contributionSpecs: state.contributionSpecs ?? [],
    overflow,
    indBalance: new Map(state.indBalance),
  };
  creditOverflow(ledger, byKind.overflow, new Map());
  return { total: total + overflowTotal(overflow), byKind };
}
