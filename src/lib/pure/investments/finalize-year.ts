/** What finalizing a Performance year writes: the finalized annual rows,
 *  next year's opening rows and the year's gross income.
 *  finalizePerformanceYear writes them in one transaction. */
import { toNumber } from "@/lib/utils/numbers";
import { PERF_CATEGORY_PORTFOLIO } from "@/lib/config/display-labels";
import { findActiveJob, type JobLike } from "@/lib/pure/household/profiles";
import {
  resolvePersonYearIncome,
  type SalaryProfileActiveMap,
} from "@/lib/pure/household/compensation";
import { rowColumns, type YearRow } from "./year-row-values";
import {
  getEffectiveCategory,
  type AnnualCategory,
  type StoredParentCategory,
} from "./annual-rollups";

/** A category's (or Portfolio's) annual_performance columns once finalized. */
export function finalizedAnnualFields(row: YearRow) {
  return {
    isFinalized: true,
    isCurrentYear: false,
    isImmutable: true,
    ...rowColumns(row),
  };
}

/** Next year's account_performance row for an active account: it opens at
 *  this year's ending balance, with no flows yet. */
export function nextYearAccountRow(
  a: {
    institution: string;
    accountLabel: string;
    ownerPersonId: number | null;
    parentCategory: StoredParentCategory;
    performanceAccountId: number;
    endingBalance: string;
  },
  allPerfAccounts: { id: number; parentCategory: StoredParentCategory }[],
  nextYear: number,
) {
  const masterAccount = a.performanceAccountId
    ? allPerfAccounts.find((m) => m.id === a.performanceAccountId)
    : null;
  return {
    year: nextYear,
    institution: a.institution,
    accountLabel: a.accountLabel,
    ownerPersonId: a.ownerPersonId,
    parentCategory: masterAccount?.parentCategory ?? a.parentCategory,
    isActive: true,
    performanceAccountId: a.performanceAccountId,
    beginningBalance: a.endingBalance, // prev year ending = next year beginning
    totalContributions: "0",
    yearlyGainLoss: "0",
    endingBalance: a.endingBalance, // start with same as beginning
    employerContributions: "0",
    fees: "0",
    distributions: "0",
  };
}

/** Next year's annual_performance row for a category (Portfolio: every
 *  active account), carrying this year's finalized lifetime totals. */
export function nextYearAnnualRow(
  nextYear: number,
  category: string,
  activeAccounts: (Parameters<typeof getEffectiveCategory>[0] & {
    endingBalance: string;
  })[],
  finalizeLookups: Parameters<typeof getEffectiveCategory>[1],
  finalizedAnnualRows: {
    category: AnnualCategory;
    lifetimeGains: string;
    lifetimeContributions: string;
    lifetimeMatch: string;
  }[],
) {
  const catAccounts =
    category === PERF_CATEGORY_PORTFOLIO
      ? activeAccounts
      : activeAccounts.filter(
          (a) => getEffectiveCategory(a, finalizeLookups) === category,
        );

  const beginBalance = catAccounts.reduce(
    (sum, a) => sum + toNumber(a.endingBalance),
    0,
  );
  const prev = finalizedAnnualRows.find((r) => r.category === category);

  return {
    year: nextYear,
    category,
    beginningBalance: beginBalance.toFixed(2),
    totalContributions: "0",
    yearlyGainLoss: "0",
    endingBalance: beginBalance.toFixed(2),
    employerContributions: "0",
    fees: "0",
    distributions: "0",
    lifetimeGains: prev?.lifetimeGains ?? "0",
    lifetimeContributions: prev?.lifetimeContributions ?? "0",
    lifetimeMatch: prev?.lifetimeMatch ?? "0",
    isCurrentYear: true,
    isFinalized: false,
  };
}

/** The household's gross income (salary + bonus) for the year, whether anyone's
 *  income for it was recorded, and each person's (`resolvePersonYearIncome`). */
export function yearGrossIncome<P extends { id: number }>(
  year: number,
  currentYear: number,
  allPeople: readonly P[],
  allJobs: (JobLike & { id: number })[],
  salaryRowByPerson: Map<
    number,
    NonNullable<Parameters<typeof resolvePersonYearIncome>[2]>
  >,
  salaryProfileActiveMap: SalaryProfileActiveMap,
  asOf: Date,
) {
  const perPerson = allPeople.map((person) => ({
    person,
    income: resolvePersonYearIncome(
      year,
      currentYear,
      salaryRowByPerson.get(person.id),
      findActiveJob(allJobs, person.id, asOf)?.id ?? null,
      salaryProfileActiveMap,
    ),
  }));
  const grossIncome = perPerson.reduce(
    (sum, { income }) => sum + (income.salary + income.bonus),
    0,
  );
  const anyIncomeRecorded = perPerson.some(({ income }) => income.recorded);
  return { grossIncome, anyIncomeRecorded, perPerson };
}

/** Of the two snapshots bracketing Dec 31, the one nearest it, or none. */
export function nearestToYearEnd<T extends { snapshotDate: string }>(
  yearEndDate: string,
  candidates: (T | undefined)[],
): T[] {
  const daysFromYearEnd = (d: string) =>
    Math.abs(Date.parse(d) - Date.parse(yearEndDate));
  return candidates
    .filter((x) => x !== undefined)
    .sort(
      (a, b) =>
        daysFromYearEnd(a.snapshotDate) - daysFromYearEnd(b.snapshotDate),
    )
    .slice(0, 1);
}
