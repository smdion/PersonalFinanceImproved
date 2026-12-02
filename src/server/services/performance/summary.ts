import type { Db } from "@/lib/db";
import { asc } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { loadStoredStamp } from "@/lib/db/stored-setting";
import { getLatestSnapshot } from "@/server/data/snapshots";
import { getAllPeople } from "@/server/data/people";
import {
  getAccountPerformance,
  getAnnualPerformance,
} from "@/server/data/performance-rows";
import { accountDisplayName } from "@/lib/utils/format";
import { PERF_CATEGORY_PORTFOLIO } from "@/lib/config/display-labels";
import { buildPerfAccountLookups } from "@/lib/pure/investments/annual-rollups";
import { loadPerformanceChecks } from "@/server/services/performance/performance-checks";
import { withRetirementRollup } from "@/lib/pure/investments/retirement-rollup";
import { flagUncountedRows } from "@/lib/pure/investments/uncounted-rows";
import {
  performanceAnnualRows,
  performanceCategories,
  performanceLifetimeFlows,
} from "@/lib/pure/investments/performance-annual-rows";
import {
  performanceAccountRows,
  performanceBalanceMismatch,
  resolveOwnerName,
} from "@/lib/pure/investments/performance-account-rows";

export async function computePerformanceSummary(ctx: { db: Db }) {
  const [annual, accounts, perfAccounts, people, basisRows] = await Promise.all(
    [
      getAnnualPerformance(ctx.db),
      getAccountPerformance(ctx.db),
      ctx.db
        .select()
        .from(schema.performanceAccounts)
        .orderBy(
          asc(schema.performanceAccounts.displayOrder),
          asc(schema.performanceAccounts.id),
        ),
      getAllPeople(ctx.db),
      ctx.db.select().from(schema.accountBasis),
    ],
  );

  const peopleMap = new Map(people.map((p) => [p.id, p.name]));
  const perfLookups = buildPerfAccountLookups(perfAccounts);
  // Exact (account, owner, year) match, not the current-row fallback: each
  // year's column shows that year's own finalized value; no row = blank.
  const basisByKey = new Map(
    basisRows.map((b) => [
      `${b.performanceAccountId}|${b.ownerPersonId}|${b.year}`,
      b,
    ]),
  );

  const { currentYear, annualRows: categoryRows } = performanceAnnualRows(
    annual,
    accounts,
    perfLookups,
  );

  const { annualRows, unsplitYears } = withRetirementRollup(
    categoryRows,
    accounts,
    perfLookups,
    currentYear,
  );

  // Categories in annualRows, the Retirement rollup rows included
  const { categories, accountTypeCategories, parentCategories } =
    performanceCategories(annualRows);

  const rowsPerAccountYear = new Map<string, number>();
  for (const r of accounts) {
    const k = `${r.performanceAccountId}|${r.year}`;
    rowsPerAccountYear.set(k, (rowsPerAccountYear.get(k) ?? 0) + 1);
  }

  // Reconciliation checks (one path: also what "accept this gap" reads).
  const checksByRow = await loadPerformanceChecks(ctx.db, accounts);

  const { accountRows } = performanceAccountRows(
    accounts,
    perfLookups,
    basisRows,
    basisByKey,
    peopleMap,
    checksByRow,
    rowsPerAccountYear,
  );

  // Lifetime totals: use most recent Portfolio row (lifetime fields are now always computed)
  const portfolioRows = categoryRows
    .filter((r) => r.category === PERF_CATEGORY_PORTFOLIO)
    .sort((a, b) => b.year - a.year);
  const latestPortfolio = portfolioRows[0] ?? null;

  // Latest portfolio snapshot total (most accurate current value)
  const snapshotData = await getLatestSnapshot(ctx.db);
  const currentPortfolioValue = snapshotData?.total ?? null;
  const lastSnapshotDate = snapshotData?.snapshot.snapshotDate ?? null;

  // Last-updated timestamp: null until a performance write stamps it
  const performanceLastUpdated =
    (await loadStoredStamp(ctx.db, "performance_last_updated")) ?? null;

  const masterAccounts = perfAccounts.map((pa) => ({
    id: pa.id,
    institution: pa.institution,
    accountLabel: accountDisplayName(pa),
    ownerName: resolveOwnerName(pa.ownerPersonId, peopleMap),
    ownerPersonId: pa.ownerPersonId,
    ownershipType: pa.ownershipType,
    parentCategory: pa.parentCategory,
    accountType: pa.accountType,
    isActive: pa.isActive,
    displayOrder: pa.displayOrder,
    costBasis: String(pa.costBasis),
  }));

  const { lifetimeFees, lifetimeDistributions } =
    performanceLifetimeFlows(categoryRows);

  // The accounts' current-year ending balances against the latest snapshot total;
  // only when both share a date (a different date means expected staleness).
  const { balanceMismatch } = performanceBalanceMismatch(
    snapshotData,
    performanceLastUpdated,
    accountRows,
    currentYear,
  );

  return {
    categories,
    accountTypeCategories,
    parentCategories,
    currentYear,
    annualRows: flagUncountedRows(annualRows, accounts, perfLookups),
    retirementUnsplitYears: unsplitYears,
    accountRows,
    masterAccounts,
    lastSnapshotDate,
    performanceLastUpdated,
    balanceMismatch,
    lifetimeTotals: latestPortfolio
      ? {
          gains: latestPortfolio.lifetimeGains,
          contributions: latestPortfolio.lifetimeContributions,
          match: latestPortfolio.lifetimeMatch,
          fees: lifetimeFees,
          distributions: lifetimeDistributions,
          endingBalance: currentPortfolioValue ?? latestPortfolio.endingBalance,
        }
      : null,
  };
}
