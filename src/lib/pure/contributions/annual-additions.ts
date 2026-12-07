/** The annual-additions limit (IRC 415(c)), applied per employer: a plan row's employer. */
import {
  categoriesWithIrsLimit,
  getAccountTypeConfig,
  getLimitGroup,
} from "@/lib/config/account-types";
import { irsLimitOrNull } from "./irs-limits";
import { ageInYear } from "@/lib/utils/date";
import { sumBy } from "@/lib/utils/math";
import { isAlreadyIn } from "./already-in";
import type {
  CapContext,
  CapRow,
  PlanEmployer,
} from "./contribution-caps.types";

type JobPay = {
  job: { id: number };
  salary: number;
  totalComp?: number;
  /** The job ended before the date: its plan's money is already in. */
  ended?: true;
};

/** A job's gross pay for the year: salary + bonus when known, else salary. */
export const jobPay = (js: JobPay) => js.totalComp ?? js.salary;

/** A row at `jobId`'s plan fields: its employer (none for a row with no job) with that job's pay,
 *  and `alreadyIn` when the job ended before the date. */
export function planFields(
  jobId: number | null,
  jobSalaries: readonly JobPay[],
): { employer?: PlanEmployer; alreadyIn?: true } {
  if (jobId === null) return {};
  const js = jobSalaries.find((s) => s.job.id === jobId);
  return {
    employer: { key: jobId, pay: js ? jobPay(js) : null },
    ...(js?.ended ? { alreadyIn: true as const } : {}),
  };
}

/** The 415(c) keys of a plan type (its annual-additions limit), or undefined when it has none. */
function additionsKeys(type: string) {
  const category = categoriesWithIrsLimit().find((c) => c === type);
  const keys = category && getAccountTypeConfig(category).irsLimitKeys;
  return keys?.totalAdditions
    ? { ...keys, totalAdditions: keys.totalAdditions }
    : undefined;
}

/** The person's catch-up for a plan type at their Dec 31 age; unknown age: the largest any age
 *  gets. Null when the year's tax data lacks a catch-up row it needs. */
function catchupFor(
  type: string,
  birthYear: number | null,
  ctx: CapContext,
): number | null {
  const keys = additionsKeys(type)!;
  if (birthYear !== null) {
    const limit = irsLimitOrNull(
      type,
      ageInYear(birthYear, ctx.taxYear),
      null,
      ctx.limits,
    );
    return limit === null ? null : limit - ctx.limits[keys.base]!;
  }
  const amounts = [keys.catchup, keys.superCatchup].flatMap((k) =>
    k ? [ctx.limits[k]] : [],
  );
  const known = amounts.filter((a) => a !== undefined);
  return known.length < amounts.length ? null : Math.max(0, ...known);
}

/** The cap pass's running figures by row index: employee money kept, its factor on the configured
 *  amount, and the person's most in the row's limit group (null = no bound). */
type PassState = {
  kept: number[];
  factorOf: number[];
  maxOf: (number | null)[];
};

const BISECT_STEPS = 60;

/** Largest d in [0, hi] with fits(d), for fits true→false as d grows (fits(0) holds). */
function largestFit(hi: number, fits: (d: number) => boolean): number {
  if (fits(hi)) return hi;
  let lo = 0;
  for (let k = 0; k < BISECT_STEPS; k++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Employer money counts toward the type's own limit (its 402(g)-style room moves with the cut). */
const countsEmployerMoney = (type: string) =>
  categoriesWithIrsLimit().some(
    (c) => c === type && getAccountTypeConfig(c).matchCountsTowardLimit,
  );

/** A row's configured yearly employee money (regular + bonus checks). */
export const configuredEmployee = (r: CapRow) =>
  Math.max(0, r.regularAnnual) + Math.max(0, r.bonusAnnual);

/** One employer's plan: its rows, the most its deferrals can be (its 415(c) ceiling), and the
 *  person's configured money in the same limit group at their other employers. */
type Plan = { index: number[]; most: number; elsewhere: number };

/** 415(c) per person per employer, after 402(g) (holdPlans); 402(g) room a plan's ceiling frees
 *  goes back to the person's rows still below theirs (giveBack), and the ceilings are held again
 *  until none frees (a catch-up one plan uses is gone for the next). */
export function holdToAnnualAdditions(
  rows: readonly CapRow[],
  ctx: CapContext,
  state: PassState,
): void {
  const plans = new Map<string, number[]>();
  rows.forEach((r, i) => {
    if (!additionsKeys(r.accountType) || r.personId === null || !r.employer)
      return;
    const at = `${r.personId}:${r.employer.key}`;
    plans.set(at, [...(plans.get(at) ?? []), i]);
  });
  // A plan is one employer's rows (one job), so its first row says whether it ended.
  const endedFirst = [...plans.values()].sort(
    (a, b) =>
      Number(isAlreadyIn(rows[b[0]!]!)) - Number(isAlreadyIn(rows[a[0]!]!)),
  );
  const afterDeferralCut = [...state.kept];
  let held = holdPlans(rows, ctx, state, endedFirst);
  for (let round = 0; round < endedFirst.length; round++) {
    if (!giveBack(rows, state, afterDeferralCut, held)) break;
    held = holdPlans(rows, ctx, state, endedFirst);
  }
  for (const { index, most, elsewhere } of held)
    for (const i of index)
      state.maxOf[i] = Math.min(state.maxOf[i] ?? Infinity, most + elsewhere);
}

/** Each plan held to its 415(c) ceiling: deferrals + employer money within min(limit, pay), the rest
 *  catch-up up to what's left of it and pay less other deferrals (414(v)(3)(A), (v)(2)(A)(ii)).
 *  Only employee money is cut; an ended job's plan goes first, never above what it put in. */
function holdPlans(
  rows: readonly CapRow[],
  ctx: CapContext,
  state: PassState,
  endedFirst: readonly number[][],
): Plan[] {
  const catchupLeft = new Map<number, number>();
  const held: Plan[] = [];
  for (const index of endedFirst) {
    const first = rows[index[0]!]!;
    const keys = additionsKeys(first.accountType)!;
    const limit = ctx.limits[keys.totalAdditions];
    if (limit === undefined || ctx.limits[keys.base] === undefined) continue;
    const pid = first.personId!;
    const pay = first.employer!.pay;
    const bound = pay === null ? limit : Math.min(limit, Math.max(0, pay));
    const birthYear = ctx.people.find((p) => p.id === pid)?.birthYear ?? null;
    const catchup =
      catchupLeft.get(pid) ?? catchupFor(first.accountType, birthYear, ctx);
    if (catchup === null) continue;
    const kept = sumBy(index, (i) => state.kept[i]!);
    const f0 = state.factorOf[index[0]!]!;
    const ids = index.map((i) => rows[i]!.id);
    // Employer money when the deferrals here are `d` (a match moves with them).
    const employer = (d: number) =>
      ctx.employerAt
        ? Math.max(0, ctx.employerAt(ids, kept > 0 ? (f0 * d) / kept : f0))
        : sumBy(index, (i) => Math.max(0, rows[i]!.employerAnnual));
    const catchupAt = (d: number) =>
      d - Math.min(d, Math.max(0, bound - employer(d)));
    const fits = (d: number) =>
      catchupAt(d) <= Math.min(catchup, (pay ?? Infinity) - (d - catchupAt(d)));
    const fit = largestFit(bound + catchup, fits);
    const most = isAlreadyIn(first) ? Math.min(Math.max(kept, 0), fit) : fit;
    catchupLeft.set(
      pid,
      Math.max(0, catchup - catchupAt(Math.min(kept, most))),
    );
    // The person's configured money in the same limit group at their other employers (as
    // configured, so the result doesn't depend on which employer this pass reaches first).
    const elsewhere = rows.reduce(
      (sum, r, j) =>
        r.personId === pid &&
        !index.includes(j) &&
        getLimitGroup(r.accountType) === getLimitGroup(first.accountType)
          ? sum + configuredEmployee(r)
          : sum,
      0,
    );
    for (const i of index) {
      if (kept > most) {
        state.kept[i] = (state.kept[i]! * most) / kept;
        state.factorOf[i] = (state.factorOf[i]! * most) / kept;
      }
    }
    held.push({ index, most, elsewhere });
  }
  return held;
}

/** Water-fill: a person's rows in a limit group take one factor f on their configured money (a plan's
 *  rows held to its ceiling), the largest f within their 402(g) room and what ended plans returned.
 *  Ended-job and joint rows, and a group counting employer money, stay. True when a row got more. */
function giveBack(
  rows: readonly CapRow[],
  state: PassState,
  afterDeferralCut: readonly number[],
  held: readonly Plan[],
): boolean {
  const ceilingOf = new Map<number, Plan>();
  for (const plan of held) for (const i of plan.index) ceilingOf.set(i, plan);
  const groups = new Map<string, number[]>();
  const endedOf = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const group = getLimitGroup(r.accountType);
    if (!group || r.personId === null) return;
    if (countsEmployerMoney(r.accountType)) return;
    const at = `${r.personId}:${group}`;
    const into = isAlreadyIn(r) ? endedOf : groups;
    into.set(at, [...(into.get(at) ?? []), i]);
  });
  let changed = false;
  for (const [at, index] of groups) {
    // Deferrals returned to correct 415(c) don't count toward 402(g) (Rev. Proc. 2021-30 § 6.06(2)).
    const returned = sumBy(
      endedOf.get(at) ?? [],
      (i) => afterDeferralCut[i]! - state.kept[i]!,
    );
    const below = index.some(
      (i) => state.kept[i]! < afterDeferralCut[i]! - 1e-9,
    );
    if (!below && returned <= 1e-9) continue;
    const room = sumBy(index, (i) => afterDeferralCut[i]!) + returned;
    /** Row i's factor at f: f, or its plan's ceiling share when that is lower. */
    const factorAt = (i: number, f: number) => {
      const plan = ceilingOf.get(i);
      if (!plan) return f;
      const asked = sumBy(plan.index, (j) => configuredEmployee(rows[j]!));
      return asked > 0 ? Math.min(f, plan.most / asked) : f;
    };
    const total = (f: number) =>
      sumBy(index, (i) => configuredEmployee(rows[i]!) * factorAt(i, f));
    const f = largestFit(1, (x) => total(x) <= room);
    for (const i of index) {
      const back = configuredEmployee(rows[i]!) * factorAt(i, f);
      if (back <= state.kept[i]! + 1e-9) continue;
      state.kept[i] = back;
      state.factorOf[i] = factorAt(i, f);
      changed = true;
    }
  }
  return changed;
}
