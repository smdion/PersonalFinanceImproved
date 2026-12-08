import {
  type AccountCategory,
  categoriesWithIrsLimit,
  getAccountTypeConfig,
  getDefaultAccumulationOrder,
  isPortfolioParent,
  isRetirementParent,
} from "@/lib/config/account-types";
import { capMessage } from "@/lib/pure/contributions/contribution-caps";
import { combinedCoverage } from "@/lib/pure/contributions/limit-coverage";
import { roundToCents, sumBy } from "@/lib/utils/math";
import type { ContributionAccountRow } from "@/lib/pure/contributions/contribution-account-row";
import {
  groupViews,
  typeSums,
  withTypeRoom,
  type ContributionGroupEntry as GroupEntry,
} from "@/lib/pure/contributions/contribution-group";
import type {
  AccountTypeSnapshot,
  PerContributionData,
} from "@/lib/pure/contributions/summary.types";

export function accountTypeSnapshots(
  rawContribs: ContributionAccountRow[],
  resolveContributionLimit: (
    accountType: string,
    hsaCoverageType: string | null,
  ) => number,
  categoryMap: Map<string, GroupEntry>,
  salary: number,
  inPriorYearWindow: boolean,
  resolveContributionPriorYearLimit: (
    accountType: string,
    hsaCoverageType: string | null,
  ) => number | null,
) {
  const coverageFor = (rawCat: string) =>
    combinedCoverage(
      rawContribs
        .filter((c) => c.accountType === rawCat)
        .map((c) => c.hsaCoverageType ?? null),
    );
  const getLimitForCategory = (rawCat: string): number =>
    resolveContributionLimit(rawCat, coverageFor(rawCat));

  const accountTypes: AccountTypeSnapshot[] = [];
  for (const [groupKey, data] of Array.from(categoryMap)) {
    const limit = getLimitForCategory(data.categoryKey);
    const employeeContrib = roundToCents(data.employee);
    const employerMatch = roundToCents(data.match);
    const bonusAdd = roundToCents(data.bonus);
    const totalEmployee = employeeContrib + bonusAdd;
    const cfg = categoriesWithIrsLimit().includes(
      data.categoryKey as AccountCategory,
    )
      ? getAccountTypeConfig(data.categoryKey as AccountCategory)
      : null;
    // The payroll election as set up ("15% of pay"), not dollars ÷
    // salary — that ratio mixed in bonus-check money and differed
    // from what the household actually elects.
    const currentPctOfSalary = data.electedPercent;
    const ofType = typeSums(categoryMap, data.categoryKey);
    const matchCounts = cfg?.matchCountsTowardLimit ?? false;
    const views = withTypeRoom(
      groupViews(data, limit, salary, matchCounts),
      groupViews(ofType, limit, salary, matchCounts),
    );

    // Prior-year contribution data (only during IRS window for eligible types)
    let priorYearSnapshot: AccountTypeSnapshot["priorYear"];
    if (inPriorYearWindow && cfg?.supportsPriorYearContrib) {
      const pyLimit = resolveContributionPriorYearLimit(
        data.categoryKey,
        coverageFor(data.categoryKey),
      );
      if (pyLimit !== null && pyLimit > 0) {
        const amount = roundToCents(ofType.priorYearAmount);
        priorYearSnapshot = {
          amount,
          limit: pyLimit,
          remaining: Math.max(0, pyLimit - amount),
          contribs: ofType.priorYearContributions,
        };
      }
    }

    const typeRows = rawContribs.filter(
      (c) => c.accountType === data.categoryKey,
    );
    accountTypes.push({
      accountType: data.label,
      groupKey,
      categoryKey: data.categoryKey,
      performanceAccountIds: [...data.performanceAccountIds],
      parentCategory: data.parentCategory,
      limit,
      hsaCoverageType: combinedCoverage(
        typeRows.map((c) => c.hsaCoverageType ?? null),
      ),
      overBy: roundToCents(sumBy(typeRows, (c) => c.cap?.overBy ?? 0)),
      capMessages: typeRows.flatMap((c) => {
        const m = capMessage(c);
        return m ? [m] : [];
      }),
      employeeContrib: totalEmployee,
      employerMatch,
      employerMatchAvailable: Math.max(
        employerMatch,
        roundToCents(data.matchAvailable),
      ),
      totalContrib: totalEmployee + employerMatch,
      views,
      ytdDataStale: data.ytdDataStale,
      currentPctOfSalary,
      fullMatchPctOfSalary:
        data.fullMatchShareOfPay === null
          ? null
          : roundToCents(data.fullMatchShareOfPay * 100),
      tradContrib: roundToCents(data.trad),
      taxFreeContrib: roundToCents(data.taxFree),
      afterTaxContrib: roundToCents(data.afterTax),
      hsaContrib: roundToCents(data.hsa),
      nonPayrollContrib: roundToCents(data.nonPayroll),
      payrollDeductedContrib: roundToCents(data.payrollDeducted),
      bonusContrib: bonusAdd,
      isJoint: data.isJoint,
      hasDiscountBar: data.hasDiscountBar,
      employerMatchLabel: data.employerMatchLabel,
      targetAnnual: data.targetAnnual,
      allocationPriority: data.allocationPriority,
      priorYear: priorYearSnapshot,
    });
  }

  // Sort: config-defined accumulation order (using categoryKey for lookup), then others
  const order = getDefaultAccumulationOrder() as string[];
  accountTypes.sort((a, b) => {
    const ai = order.indexOf(a.categoryKey);
    const bi = order.indexOf(b.categoryKey);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  return { accountTypes };
}

export function contributionTotals(
  accountTypes: AccountTypeSnapshot[],
  perContribData: PerContributionData[],
  rawContribs: ContributionAccountRow[],
  categoryMap: Map<string, GroupEntry>,
) {
  const retirement = accountTypes.filter((a) =>
    isRetirementParent(a.parentCategory),
  );
  const portfolio = accountTypes.filter((a) =>
    isPortfolioParent(a.parentCategory),
  );
  const retirementWithoutMatch = roundToCents(
    retirement.reduce((s, a) => s + a.employeeContrib, 0),
  );
  const retirementWithMatch = roundToCents(
    retirement.reduce((s, a) => s + a.totalContrib, 0),
  );
  const portfolioWithoutMatch = roundToCents(
    portfolio.reduce((s, a) => s + a.employeeContrib, 0),
  );
  const portfolioWithMatch = roundToCents(
    portfolio.reduce((s, a) => s + a.totalContrib, 0),
  );

  // YTD actuals from performance data — sum by parent category
  const ytdActualRetirement = roundToCents(
    perContribData
      .filter((_pcd, index) =>
        isRetirementParent(rawContribs[index]?.parentCategory ?? ""),
      )
      .reduce((s, pcd) => s + (pcd.ytdActual?.contributions ?? 0), 0),
  );
  const ytdActualPortfolio = roundToCents(
    perContribData
      .filter((_pcd, index) =>
        isPortfolioParent(rawContribs[index]?.parentCategory ?? ""),
      )
      .reduce((s, pcd) => s + (pcd.ytdActual?.contributions ?? 0), 0),
  );
  const ytdActualRetirementMatch = roundToCents(
    perContribData
      .filter((_pcd, index) =>
        isRetirementParent(rawContribs[index]?.parentCategory ?? ""),
      )
      .reduce((s, pcd) => s + (pcd.ytdActual?.employerMatch ?? 0), 0),
  );
  const ytdActualPortfolioMatch = roundToCents(
    perContribData
      .filter((_pcd, index) =>
        isPortfolioParent(rawContribs[index]?.parentCategory ?? ""),
      )
      .reduce((s, pcd) => s + (pcd.ytdActual?.employerMatch ?? 0), 0),
  );

  // Blended totals: sum per-category blended amounts (method-aware remaining fractions)
  const catEntries = Array.from(categoryMap.entries());
  const retCats = catEntries.filter(([, d]) =>
    isRetirementParent(d.parentCategory),
  );
  const portCats = catEntries.filter(([, d]) =>
    isPortfolioParent(d.parentCategory),
  );
  const blendedRetWithoutMatch = roundToCents(
    retCats.reduce((s, [, d]) => s + d.blendedEmployee, 0),
  );
  const blendedRetWithMatch = roundToCents(
    retCats.reduce((s, [, d]) => s + d.blendedEmployee + d.blendedMatch, 0),
  );
  const blendedPortWithoutMatch = roundToCents(
    portCats.reduce((s, [, d]) => s + d.blendedEmployee, 0),
  );
  const blendedPortWithMatch = roundToCents(
    portCats.reduce((s, [, d]) => s + d.blendedEmployee + d.blendedMatch, 0),
  );

  return {
    retirementWithoutMatch,
    retirementWithMatch,
    portfolioWithoutMatch,
    portfolioWithMatch,
    ytdActualRetirement,
    ytdActualPortfolio,
    ytdActualRetirementMatch,
    ytdActualPortfolioMatch,
    blendedRetWithoutMatch,
    blendedRetWithMatch,
    blendedPortWithoutMatch,
    blendedPortWithMatch,
  };
}
