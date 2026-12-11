/** Each row's money over the checks the cap pass counts, after the pass's cut. */
import {
  type GroupableMatchRow,
  computeGroupedEmployerMatch,
  storedMatchRate,
} from "./employer-match";
import type { ContributionRow, JobRef } from "./contribution-rows";
import { type CapJobPay, rowAmountsOverChecks } from "./this-year-amounts";
import { toNumber } from "@/lib/utils/numbers";

type RowAmounts = {
  annualById: ReadonlyMap<number, number>;
  salaryById: ReadonlyMap<number, number>;
};

/** The grouped match on the given money and pay, each row's money times `factorOf(id)`. */
export function matchWithCuts(
  rows: readonly ContributionRow[],
  { annualById, salaryById }: RowAmounts,
  limits: Readonly<Record<string, number>>,
) {
  const terms = rows.map((c): Omit<GroupableMatchRow, "annual" | "salary"> => ({
    id: c.id,
    jobId: c.jobId,
    personId: c.personId,
    performanceAccountId: c.performanceAccountId,
    accountType: c.accountType,
    parentCategory: c.parentCategory,
    contributionMethod: c.contributionMethod,
    employerMatchType: c.employerMatchType,
    employerMatchValue: toNumber(c.employerMatchValue),
    employerMatchRate: storedMatchRate(c.employerMatchRate),
    employerMaxMatchPct: toNumber(c.employerMaxMatchPct),
    employerMatchTaxTreatment: "pre_tax",
  }));
  return (factorOf: (id: number) => number) =>
    computeGroupedEmployerMatch(
      terms.map((t) => ({
        ...t,
        annual: annualById.get(t.id)! * factorOf(t.id),
        salary: salaryById.get(t.id)!,
      })),
      limits,
    );
}

/** A row's money in the pass's year: `employee` holds its bonus-check money (`bonus`), and
 *  `match` the match on it (`matchOnBonus`); `matchAvailable` is the full match. */
export type RowYearMoney = {
  employee: number;
  bonus: number;
  match: number;
  matchOnBonus: number;
  matchAvailable: number;
};

/** Each row's money over the pass's checks (`all`, rowAmountsOverChecks), cut by `factorOf`:
 *  the bonus-check part is the money less the same checks' money with no bonus. */
export function rowYearMoney(
  rows: readonly ContributionRow[],
  all: RowAmounts,
  ctx: {
    activeJobs: readonly JobRef[];
    jobSalaries: readonly CapJobPay[];
    limits: Readonly<Record<string, number>>;
  },
  factorOf: (id: number) => number,
): Map<number, RowYearMoney> {
  const regular = rowAmountsOverChecks(
    rows,
    ctx.activeJobs,
    ctx.jobSalaries.map((js) => ({ ...js, bonusGross: 0 })),
  );
  const match = matchWithCuts(rows, all, ctx.limits)(factorOf);
  const regularMatch = matchWithCuts(rows, regular, ctx.limits)(factorOf);
  return new Map(
    rows.map((r) => {
      const factor = factorOf(r.id);
      const money = all.annualById.get(r.id)!;
      const { matchAnnual, matchAvailableAnnual } = match.get(r.id)!;
      return [
        r.id,
        {
          employee: money * factor,
          bonus: (money - regular.annualById.get(r.id)!) * factor,
          match: matchAnnual,
          matchOnBonus: matchAnnual - regularMatch.get(r.id)!.matchAnnual,
          matchAvailable: matchAvailableAnnual,
        },
      ];
    }),
  );
}
