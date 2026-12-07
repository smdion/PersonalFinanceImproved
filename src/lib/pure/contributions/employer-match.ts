/**
 * Employer match: one account's match (computeEmployerMatch), a Roth +
 * Traditional pair capped together as one account (computeGroupedEmployerMatch),
 * and which match groups count the bonus check (matchPayGroupsWithBonus).
 */
import type {
  AccountOwnership,
  ContributionMethod,
  EmployerMatchType,
  MatchTaxTreatment,
} from "@/lib/config/enum-values";
import {
  categoriesWithIrsLimit,
  getAccountTypeConfig,
} from "@/lib/config/account-types";
import { rowTakesFromBonusCheck } from "@/lib/pure/paycheck/bonus";
import { applyCeiling, storedCeiling } from "@/lib/utils/ceiling";
import { percentFromRate } from "@/lib/utils/match-rate";
import {
  fractionFromPercent,
  parseEmployerMatch,
  type Fraction,
} from "@/lib/pure/contributions/contribution-amount";

/**
 * Compute annual employer match from DB contribution row fields
 * (`parseEmployerMatch` reads the stored terms).
 */
export function computeEmployerMatch(
  matchType: EmployerMatchType | null,
  matchValue: number,
  maxMatchPercent: number,
  empContributionAnnual: number,
  /** "combined": a group's total, read as a share of pay. */
  empContributionMethod: ContributionMethod | "combined",
  empContributionValue: number,
  salary: number,
  /** The stored rate of a percent match; null: none stored. */
  matchRate: Fraction | null = null,
): number {
  const match = parseEmployerMatch(
    matchType,
    matchValue,
    maxMatchPercent,
    matchRate,
  );
  if (match.kind === "none") return 0;
  if (match.kind === "flat") return match.perYear;
  if (salary <= 0) return 0;
  const employeePercent =
    empContributionMethod === "percent_of_salary"
      ? fractionFromPercent(empContributionValue)
      : empContributionAnnual / salary;
  return salary * applyCeiling(employeePercent, match.capOfPay) * match.rate;
}

/** The pay a plan counts for its match: min(pay, the year's IRC 401(a)(17) limit) where the
 *  account type has one; all of pay where it has none or the year's limits don't key it. */
export function planCompensation(
  accountType: string,
  pay: number,
  limits: Readonly<Record<string, number>>,
): number {
  const category = categoriesWithIrsLimit().find((c) => c === accountType);
  const key =
    category && getAccountTypeConfig(category).irsLimitKeys?.compensationLimit;
  const limit = key ? limits[key] : undefined;
  return limit === undefined ? pay : Math.min(pay, limit);
}

const isPercentOfPay = (row: Pick<GroupableMatchRow, "contributionMethod">) =>
  row.contributionMethod === "percent_of_salary";

/** The deferral the plan counts for its match: a percent elector's rate × the pay the plan
 *  counts (`annual` scaled to it); a dollar amount as it is. */
function countedDeferral(
  row: Pick<GroupableMatchRow, "contributionMethod" | "annual" | "salary">,
  pay: number,
): number {
  return isPercentOfPay(row) && pay !== row.salary
    ? (row.annual * pay) / row.salary
    : row.annual;
}

/** A stored rate as a Fraction; null where none is stored. Read as its
 *  whole percent over 100, the double the value read gave before the rate
 *  (66.67 / 100, not 0.6667), so no figure moves by a cent. */
export function storedMatchRate(stored: unknown): Fraction | null {
  if (stored == null || stored === "") return null;
  const percent = percentFromRate(stored);
  return percent === null ? null : fractionFromPercent(parseFloat(percent));
}

/** The rate a row carries once a profile entry merges onto it: the entry's
 *  own; none when the entry has a value of its own but no rate (that value
 *  is read); else the row's. */
export function mergedMatchRate(
  row: object,
  entry: Readonly<Record<string, unknown>>,
): string | number | null {
  const rate = Object.hasOwn(entry, "employerMatchRate")
    ? entry["employerMatchRate"]
    : Object.hasOwn(entry, "employerMatchValue")
      ? null
      : "employerMatchRate" in row
        ? row.employerMatchRate
        : null;
  return typeof rate === "string" || typeof rate === "number" ? rate : null;
}

/** A profile entry as it merges onto a row, with the rate the merged row
 *  carries (mergedMatchRate). */
export function entryWithMergedRate(
  row: object,
  entry: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return { ...entry, employerMatchRate: mergedMatchRate(row, entry) };
}

/**
 * Minimal row shape `computeGroupedEmployerMatch` needs — any call site
 * adapts its own richer row type down to this before calling.
 */
export type GroupableMatchRow = {
  id: number;
  jobId: number | null;
  personId: number | null;
  /** The tracked account the row pays into (null: none linked). */
  performanceAccountId: number | null;
  accountType: string;
  parentCategory: string;
  /** This row's own annual contribution, already computed by the caller
   *  (via computeAnnualContribution) against `salary` below. */
  annual: number;
  /** How `annual` is set: a percent of pay counts on the pay the plan counts (401(a)(17)). */
  contributionMethod: ContributionMethod;
  /** The salary this row's contribution is measured against; every row in a group
   *  must resolve the same one (a mismatch is an error, never averaged). */
  salary: number;
  employerMatchType: EmployerMatchType | null;
  employerMatchValue: number;
  /** A percent match per contributed dollar, as stored (storedMatchRate);
   *  null: none stored (the value is read). Not employerMatchRateByCategory
   *  (match dollars as a share of total pay). */
  employerMatchRate: Fraction | null;
  /** Fraction (e.g. 0.06 for 6%), not a whole-number percent — matches how
   *  computeEmployerMatch already reads it. */
  employerMaxMatchPct: number;
  employerMatchTaxTreatment: MatchTaxTreatment;
};

type GroupedMatchResult = {
  matchAnnual: number;
  /** The match at the plan's cap (contributing at least the capped
   *  percent of pay) — the most the employer would put in. */
  matchAvailableAnnual: number;
  /** The share of pay the account must get (all its splits together) for
   *  the full match — a percent-of-contribution match's cap; null when the
   *  match doesn't depend on how much goes in (flat or uncapped). */
  fullMatchShareOfPay: number | null;
  employerMatchTaxTreatment: MatchTaxTreatment;
};

/** One physical account's match group: job (or person, when jobless; or the tracked account,
 *  when joint) + account type + parent category. Capped per group, on the group's pay. */
export function matchGroupKey(r: {
  jobId: number | null;
  personId: number | null;
  performanceAccountId: number | null;
  accountType: string;
  parentCategory: string | null;
}): string {
  // An unlinked joint row keeps person:null: the account it pays into is unknown.
  const jobKey =
    r.jobId != null
      ? `job:${r.jobId}`
      : r.personId == null && r.performanceAccountId != null
        ? `joint:${r.performanceAccountId}`
        : `person:${r.personId}`;
  return `${jobKey}:${r.accountType}:${r.parentCategory}`;
}

/**
 * Match groups whose bonus check takes a deferral (on any row): their match is figured on
 * base salary plus the bonus; others on base salary. Every match path uses this rule.
 */
export function matchPayGroupsWithBonus(
  rows: readonly {
    jobId: number | null;
    personId: number | null;
    performanceAccountId: number | null;
    accountType: string;
    parentCategory: string | null;
    isPayrollDeducted?: boolean | null;
    ownership: AccountOwnership;
    fromBonus?: boolean | null;
  }[],
): Set<string> {
  return new Set(rows.filter(rowTakesFromBonusCheck).map(matchGroupKey));
}

type MatchGroupRow = Parameters<typeof matchGroupKey>[0] & {
  id: number;
  employerMatchType: EmployerMatchType | null;
};

/** Each match group's rows, and the ones that carry a real match type, lowest id first. */
function matchGroups<R extends MatchGroupRow>(rows: readonly R[]) {
  const groups = new Map<string, R[]>();
  for (const r of rows) {
    const key = matchGroupKey(r);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((members) => ({
    members,
    configRows: members
      .filter((m) => m.employerMatchType && m.employerMatchType !== "none")
      .sort((a, b) => a.id - b.id),
  }));
}

/** Groups where more than one row carries match config: the one matched on
 *  (`used`, the lowest id) and the rows whose config is left unread. */
export function matchedSiblings(
  rows: readonly MatchGroupRow[],
): { used: number; ignored: number[] }[] {
  return matchGroups(rows)
    .filter(({ configRows }) => configRows.length > 1)
    .map(({ configRows: [used, ...rest] }) => ({
      used: used!.id,
      ignored: rest.map((r) => r.id),
    }));
}

/** The matchedSiblings groups of `after` that no group of `before` holds whole:
 *  new, or grown by an account. A group kept or shrunk isn't listed. */
export function newMatchedSiblings(
  before: readonly MatchGroupRow[],
  after: readonly MatchGroupRow[],
): { used: number; ignored: number[] }[] {
  const held = matchedSiblings(before).map(
    ({ used, ignored }) => new Set([used, ...ignored]),
  );
  return matchedSiblings(after).filter(
    ({ used, ignored }) =>
      !held.some((ids) => [used, ...ignored].every((id) => ids.has(id))),
  );
}

/**
 * Employer match per row, capped once per match group (Roth/Traditional splits combined) on the
 * pay the plan counts (planCompensation), then shared back by contribution. A group with more
 * than one configured row matches on its lowest id's terms (matchedSiblings names the rest).
 */
export function computeGroupedEmployerMatch(
  rows: GroupableMatchRow[],
  limits: Readonly<Record<string, number>>,
): Map<number, GroupedMatchResult> {
  const result = new Map<number, GroupedMatchResult>();
  matchGroups(rows).forEach(({ members, configRows }) => {
    if (configRows.length === 0) {
      for (const m of members) {
        result.set(m.id, {
          matchAnnual: 0,
          matchAvailableAnnual: 0,
          fullMatchShareOfPay: null,
          employerMatchTaxTreatment: m.employerMatchTaxTreatment,
        });
      }
      return;
    }

    const winner = configRows[0]!;
    const combinedAnnual = members.reduce((sum, m) => sum + m.annual, 0);

    for (const m of members) {
      if (Math.abs(m.salary - winner.salary) > 0.01) {
        throw new Error(
          `Contribution rows ${winner.id} and ${m.id} grouped as the same ` +
            `account (job/person + accountType + parentCategory) resolved ` +
            `to different salaries (${winner.salary} vs ${m.salary}) — the ` +
            `grouping key assumes siblings share one job's salary.`,
        );
      }
    }

    // Once per group on the combined deferral the plan counts, with a non-"percent_of_salary"
    // method so the rate comes from counted/pay; flat match types
    // are counted once, not per sibling row.
    const pay = planCompensation(winner.accountType, winner.salary, limits);
    const counted = members.reduce(
      (sum, m) => sum + countedDeferral(m, pay),
      0,
    );
    const totalMatch = computeEmployerMatch(
      winner.employerMatchType,
      winner.employerMatchValue,
      winner.employerMaxMatchPct,
      counted,
      "combined", // not "percent_of_salary" — see comment above
      0,
      pay,
      winner.employerMatchRate,
    );

    // The full match: the same formula with the group contributing at
    // least the capped percent of pay. Uncapped or flat matches can't go
    // higher than what's already captured.
    const cap = storedCeiling(winner.employerMaxMatchPct);
    const capAnnual = cap.kind === "at" ? cap.amount * pay : counted;
    const availableMatch = computeEmployerMatch(
      winner.employerMatchType,
      winner.employerMatchValue,
      winner.employerMaxMatchPct,
      Math.max(counted, capAnnual),
      "combined",
      0,
      pay,
      winner.employerMatchRate,
    );
    // The full match's share of salary: a percent elector's is the cap; dollars
    // reach it at the cap's share of the pay the plan counts.
    const fullMatchShare =
      cap.kind !== "at"
        ? null
        : isPercentOfPay(winner) || pay === winner.salary
          ? cap.amount
          : (cap.amount * pay) / winner.salary;

    for (const m of members) {
      const share =
        combinedAnnual > 0 ? m.annual / combinedAnnual : 1 / members.length;
      result.set(m.id, {
        matchAnnual: totalMatch * share,
        matchAvailableAnnual: availableMatch * share,
        fullMatchShareOfPay:
          winner.employerMatchType === "percent_of_contribution"
            ? fullMatchShare
            : null,
        // Match tax character is a plan property, not a per-split-row one
        // — every row in the group gets the winning row's value, never its
        // own (a Roth/Trad split shift must never reclassify match dollars).
        employerMatchTaxTreatment: winner.employerMatchTaxTreatment,
      });
    }
  });

  return result;
}
