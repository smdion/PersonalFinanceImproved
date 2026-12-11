import {
  getDisplayConfig,
  isAfterTaxTreatment,
  isHsaTreatment,
  isPreTaxTreatment,
  isTaxFree,
} from "@/lib/config/account-types";
import { contributionGroup } from "./contribution-group";
import { parseEmployerMatch } from "@/lib/pure/contributions/contribution-amount";
import { capMessage } from "@/lib/pure/contributions/contribution-caps";
import { resolveIrsLimit } from "@/lib/pure/contributions/irs-limits";
import { personLimitCoverage } from "@/lib/pure/contributions/limit-coverage";
import type { AccountViewMetrics } from "@/lib/pure/contributions/view-metrics";
import {
  contribRemainingFraction,
  monthsDoneYtd,
} from "@/lib/pure/paycheck/pay-periods-in-year";
import { rowChecksLeft } from "@/lib/pure/paycheck/job-last-check";
import { isPaidThroughPayroll } from "@/lib/pure/paycheck/bonus";
import { roundToCents } from "@/lib/utils/math";
import { toNumber } from "@/lib/utils/numbers";
import type { ContributionAccountRow } from "@/lib/pure/contributions/contribution-account-row";
import type { AccountTypeSnapshot } from "@/lib/pure/contributions/summary.types";
import { jointRowAmounts } from "@/lib/pure/contributions/row-amounts";

export function jointAccountRows(
  contributions: ContributionAccountRow[],
  jobs: Parameters<typeof jointRowAmounts>[1],
  perfLabelMap: Map<number, string>,
  asOfDate: Date,
  liveThroughToday: Set<number>,
  perfActualMap: Map<number, { contributions: number; employerMatch: number }>,
  contributedThrough: Map<number, string>,
  householdAge: number,
  limitsRecord: Record<string, number>,
  jointAccountTypes: AccountTypeSnapshot[],
  filingStatus: string,
) {
  const household = { rows: contributions, filingStatus };
  for (const { row: c, annual, periodsPerYear } of jointRowAmounts(
    contributions,
    jobs,
    asOfDate,
  )) {
    const match = parseEmployerMatch(
      c.employerMatchType,
      toNumber(c.employerMatchValue),
      toNumber(c.employerMaxMatchPct),
    );
    const matchAnnual = match.kind === "flat" ? match.perYear : 0;
    const linkedPerfLabel = c.performanceAccountId
      ? perfLabelMap.get(c.performanceAccountId)
      : null;
    const jDisplay = getDisplayConfig(c.accountType, c.subType);
    const group = contributionGroup(c, linkedPerfLabel);
    // The coverage the cap sizes the row's owner at (Family on a shared limit), else the row's own.
    const owner = { ...household, personId: c.personId };
    const coverage =
      personLimitCoverage(c.accountType, owner) ?? c.hsaCoverageType ?? null;
    const amount = roundToCents(annual);

    const viewOf = (emp: number, match: number): AccountViewMetrics => ({
      employeeContrib: roundToCents(emp),
      employerMatch: roundToCents(match),
      totalContrib: roundToCents(emp + match),
      fundingPct: 0,
      fundingMissing: 0,
      pctOfSalaryToMax: null,
    });
    const jointViewMetrics = viewOf(annual, matchAnnual);
    // Live actuals (portfolio permission): YTD is the money in so far; Year-End adds the rest of
    // the year on this contribution's own schedule — the same rule as the per-person accounts.
    const jointActual =
      c.performanceAccountId != null &&
      liveThroughToday.has(c.performanceAccountId)
        ? perfActualMap.get(c.performanceAccountId)
        : undefined;
    const jointRemaining = contribRemainingFraction(c.contributionMethod, {
      // A joint contribution has no job: no anchor payday to walk.
      checksLeft: rowChecksLeft(undefined, asOfDate, periodsPerYear),
      monthsElapsed: monthsDoneYtd(
        asOfDate,
        c.performanceAccountId != null
          ? contributedThrough.get(c.performanceAccountId)
          : null,
      ),
    });
    jointAccountTypes.push({
      accountType: group.label,
      groupKey: group.groupKey,
      categoryKey: group.categoryKey,
      parentCategory: group.parentCategory,
      overBy: roundToCents(c.cap?.overBy ?? 0),
      capMessages: [capMessage(c)].filter((m) => m !== null),
      hsaCoverageType: c.hsaCoverageType ?? null,
      limitCoverage: coverage,
      limit: resolveIrsLimit(
        c.accountType,
        householdAge,
        coverage,
        limitsRecord,
      ),
      employeeContrib: amount,
      employerMatch: roundToCents(matchAnnual),
      employerMatchAvailable: roundToCents(matchAnnual),
      totalContrib: roundToCents(annual + matchAnnual),
      views: jointActual
        ? {
            projected: jointViewMetrics,
            blended: viewOf(
              jointActual.contributions + annual * jointRemaining,
              jointActual.employerMatch + matchAnnual * jointRemaining,
            ),
            ytd: viewOf(jointActual.contributions, jointActual.employerMatch),
          }
        : {
            projected: jointViewMetrics,
            blended: jointViewMetrics,
            ytd: jointViewMetrics,
          },
      ytdDataStale: false,
      currentPctOfSalary: null,
      fullMatchPctOfSalary: null,
      performanceAccountIds:
        c.performanceAccountId != null ? [c.performanceAccountId] : [],
      tradContrib: isPreTaxTreatment(c.taxTreatment) ? amount : 0,
      taxFreeContrib: isTaxFree(c.taxTreatment) ? amount : 0,
      afterTaxContrib: isAfterTaxTreatment(c.taxTreatment) ? amount : 0,
      hsaContrib: isHsaTreatment(c.taxTreatment) ? amount : 0,
      // Same isPayrollDeducted resolution as the per-person rows.
      nonPayrollContrib: isPaidThroughPayroll(c) ? 0 : amount,
      payrollDeductedContrib: isPaidThroughPayroll(c) ? amount : 0,
      bonusContrib: 0,
      isJoint: true,
      hasDiscountBar: jDisplay.hasDiscountBar,
      employerMatchLabel: jDisplay.employerMatchLabel,
      targetAnnual: c.targetAnnual ? Number(c.targetAnnual) : null,
      allocationPriority: c.allocationPriority,
    });
  }
}
