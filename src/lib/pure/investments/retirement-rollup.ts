import { sumBy } from "@/lib/utils/math";
import { sumAccounts, sumAnnualRows, computeReturn } from "./returns";
import { isRetirementParent } from "@/lib/config/account-types";
import {
  FULLY_RETIREMENT_PERF_CATEGORIES,
  PERF_CATEGORY_BROKERAGE,
  PERF_CATEGORY_RETIREMENT,
} from "@/lib/config/display-labels";
import { getEffectiveCategory } from "./annual-rollups";
import type { performanceAnnualRows } from "./performance-annual-rows";

export function addRetirementRollup(
  annualRows: ReturnType<typeof performanceAnnualRows>["annualRows"],
  accounts: Parameters<typeof performanceAnnualRows>[1],
  perfLookups: Parameters<typeof performanceAnnualRows>[2],
  currentYear: number | null,
) {
  const fullyRetirementCats: readonly string[] =
    FULLY_RETIREMENT_PERF_CATEGORIES;
  const retBrokerageByYear = new Map<string, typeof accounts>();
  for (const a of accounts) {
    if (
      isRetirementParent(a.parentCategory) &&
      getEffectiveCategory(a, perfLookups) === PERF_CATEGORY_BROKERAGE
    ) {
      const arr = retBrokerageByYear.get(String(a.year)) ?? [];
      arr.push(a);
      retBrokerageByYear.set(String(a.year), arr);
    }
  }

  const retYearsSet = new Set<number>();
  for (const r of annualRows) {
    if (fullyRetirementCats.includes(r.category)) retYearsSet.add(r.year);
  }
  for (const a of accounts) {
    if (isRetirementParent(a.parentCategory)) retYearsSet.add(a.year);
  }
  const retYears = Array.from(retYearsSet).sort((a, b) => a - b);

  // Retirement is always a computed rollup, so drop any stored "Retirement" row:
  // readers take the first match per year, and a stored one would shadow the
  // fresh row pushed below.
  for (let i = annualRows.length - 1; i >= 0; i--) {
    if (annualRows[i]!.category === PERF_CATEGORY_RETIREMENT)
      annualRows.splice(i, 1);
  }

  // Lifetime totals: each fully-Retirement category's own lifetime (its
  // stored history included, carried forward through a year it has no
  // row), plus the Retirement brokerage accounts' running sums.
  const catLifetime = new Map<
    string,
    { gains: number; contribs: number; match: number }
  >();
  let brokLtGains = 0,
    brokLtContributions = 0,
    brokLtMatch = 0;
  for (const year of retYears) {
    const isCurrentYear = year === currentYear;
    const existingRow = annualRows.find((r) => r.year === year);

    // Sum from annual rows for fully-Retirement categories
    const catAnnualRows = annualRows.filter(
      (r) => r.year === year && fullyRetirementCats.includes(r.category),
    );
    const annualSums = sumAnnualRows(catAnnualRows);

    // Add Retirement-parentCategory brokerage accounts
    const retBrokAccounts = retBrokerageByYear.get(String(year)) ?? [];
    const brokSums = sumAccounts(retBrokAccounts);

    const beginBalance = annualSums.beginBal + brokSums.beginBal;
    const contribs = annualSums.contribs + brokSums.contribs;
    const gainLoss = annualSums.gainLoss + brokSums.gainLoss;
    const endBalance = annualSums.endBal + brokSums.endBal;
    const employer = annualSums.employer + brokSums.employer;
    const distributions = annualSums.distributions + brokSums.distributions;
    const fees = annualSums.fees + brokSums.fees;
    const rolloverSum = annualSums.rollovers + brokSums.rollovers;

    for (const r of catAnnualRows)
      catLifetime.set(r.category, {
        gains: r.lifetimeGains,
        contribs: r.lifetimeContributions,
        match: r.lifetimeMatch,
      });
    brokLtGains += brokSums.gainLoss;
    brokLtContributions += brokSums.contribs;
    brokLtMatch += brokSums.employer;
    const carried = [...catLifetime.values()];
    const retLtGains = brokLtGains + sumBy(carried, (c) => c.gains);
    const retLtContributions =
      brokLtContributions + sumBy(carried, (c) => c.contribs);
    const retLtMatch = brokLtMatch + sumBy(carried, (c) => c.match);

    annualRows.push({
      id: -1,
      year,
      category: "Retirement",
      beginningBalance: beginBalance,
      totalContributions: contribs,
      yearlyGainLoss: gainLoss,
      endingBalance: endBalance,
      annualReturnPct: computeReturn(
        beginBalance,
        contribs,
        gainLoss,
        distributions,
        fees,
        rolloverSum,
      ),
      employerContributions: employer,
      distributions,
      fees,
      rollovers: rolloverSum,
      lifetimeGains: retLtGains,
      lifetimeContributions: retLtContributions,
      lifetimeMatch: retLtMatch,
      isCurrentYear: isCurrentYear,
      isFinalized: existingRow?.isFinalized ?? false,
    });
  }

  // Sort annual rows by year after synthesizing
  annualRows.sort((a, b) => a.year - b.year);
}
