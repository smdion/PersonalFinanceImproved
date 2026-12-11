/**
 * Each dashboard page's on-load tRPC queries and the input each call gets, for the per-page call
 * timer (page-calls.ts). `notOnLoad` names the queries a page can reach that don't run when it
 * opens, with the reason. tests/lint/page-manifest.test.ts keeps both lists together equal to the
 * queries each page's client code reaches, and SHELL equal to the layout's prefetch.
 */

/** The active profiles and today, read from the database before the run. */
export interface PageIds {
  budgetProfile: number | null;
  contributionProfile: number | null;
  salaryProfile: number | null;
  year: number;
  /** YYYY-MM-DD. */
  today: string;
}

export interface ManifestCall {
  /** The router path, e.g. `projection.computeProjection`. */
  path: string;
  /** The input the page sends; none for a query called without one. */
  input?: (ids: PageIds) => unknown;
}

/** A page.tsx prefetch. `hydrates`: the client sends the same key, so the prefetch serves its call. */
export interface ManifestPrefetch extends ManifestCall {
  hydrates: boolean;
}

export interface ManifestPage {
  /** The page's URL path. */
  route: string;
  /** Its page.tsx under src/app/(dashboard)/. */
  file: string;
  /** Its page.tsx's prefetchForPage queries, run as one request before the HTML. */
  prefetch?: ManifestPrefetch[];
  calls: ManifestCall[];
  notOnLoad?: Record<string, string>;
}

const none = () => ({});

/** The active Contribution and Salary Profiles, as every page sends them. */
const active = ({ contributionProfile, salaryProfile }: PageIds) => ({
  ...(contributionProfile != null
    ? { contributionProfileId: contributionProfile }
    : {}),
  ...(salaryProfile != null ? { salaryProfileId: salaryProfile } : {}),
});

/** The same two profiles as a projection request's selection. */
const selection = ({ contributionProfile, salaryProfile }: PageIds) => ({
  selection: {
    ...(contributionProfile != null
      ? { contribution: contributionProfile }
      : {}),
    ...(salaryProfile != null ? { salary: salaryProfile } : {}),
  },
});

/** The year-end reads' budget targeting (useYearEndTargeting). */
const targeting = ({ budgetProfile }: PageIds) =>
  budgetProfile != null ? { budgetProfileId: budgetProfile } : {};

const taxYear = ({ year }: PageIds) => ({ taxYear: year });

/** A read of the stored Coast FIRE Simulation that never starts one. */
const coastFirePeek = (ids: PageIds) => ({ ...selection(ids), peekOnly: true });

const call = (path: string, input?: ManifestCall["input"]): ManifestCall =>
  input ? { path, input } : { path };

/** A prefetch whose key the client sends too: its own call is served from the prefetch. */
const hydrating = (path: string): ManifestPrefetch => ({
  path,
  hydrates: true,
});
/** A prefetch no client call reads (another key, or a second run of a shell query). */
const unread = (path: string, input?: unknown): ManifestPrefetch => ({
  ...call(path, input === undefined ? undefined : () => input),
  hydrates: false,
});

/** The layout's prefetch (prefetchShellQueries), run before every page. */
export const SHELL: ManifestCall[] = [
  call("settings.appSettings.list"),
  call("settings.getDataFreshness"),
  call("settings.taxData.getStatus"),
  call("settings.scenarios.list"),
  call("sync.getActiveBudgetApiLink"),
  call("sync.getSyncStatus"),
  call("simplefin.getStatus"),
  call("sec.getStatus"),
  call("investments.computeHealth"),
  call("contributionProfile.list"),
  call("contributionProfile.getComparisonData"),
  call("salaryProfile.list"),
  call("retirement.retirementProfiles.list"),
  call("budget.listProfiles"),
];

/** The retirement-card, milestones and recommendations reads several pages share. */
const MILESTONE_READS: ManifestCall[] = [
  call("milestones.computeInputs", none),
  call("contribution.computeSummary", active),
  call("savings.computeSummary", none),
  call("mortgage.computeActiveSummary"),
  call("investments.getHoldingsOverview"),
  call("investments.computeBuyingMonths"),
  call("brokerage.listGoals"),
  call("contribution.computeHighIncomeLine"),
  call("projection.computeProjection", selection),
];

const RECOMMENDATION_READS: ManifestCall[] = [
  ...MILESTONE_READS,
  call("paycheck.computeSummary", active),
  call("investments.getRothIraInputs", taxYear),
];

const PROFILE_TAB_READS = "a Profiles tab or editor, not opened on load";

const BUDGET_PREFETCH = [
  unread("budget.listProfiles"),
  unread("budget.computeActiveSummary", { selectedColumn: 0 }),
];

/** Budget and Profiles render the same content. */
const BUDGET_CONTENT: Pick<ManifestPage, "calls" | "notOnLoad"> = {
  calls: [
    call("budget.computeActiveSummary", none),
    call("budget.listApiActuals", none),
    call("budget.listApiCategories", none),
    call("savings.goalProfileAllocations.list", ({ budgetProfile }) =>
      budgetProfile != null ? { profileId: budgetProfile } : null,
    ),
    call("savings.goalProfileAllocations.listSummaries"),
    call("savings.extraPaycheckRouting.list"),
    call("sync.getActiveBudgetApi"),
    call("paycheck.computeSummary", active),
    call("contribution.computeSummary", active),
    call("projection.computeProjection", selection),
  ],
  notOnLoad: Object.fromEntries(
    [
      "people.list",
      "jobs.list",
      "contribution.accounts.list",
      "performance.performanceAccounts.list",
      "contributionProfile.getById",
      "paycheck.deductions.list",
      "salaryProfile.getById",
      "projection.getProjectionMetadata",
      "projection.computeWithdrawalBracketOptimizer",
      "projection.computeSocialSecurityClaimingSweep",
      "settings.taxBrackets.list",
    ].map((path) => [path, PROFILE_TAB_READS]),
  ),
};

const relocation = (ids: PageIds) => ({
  currentProfileId: ids.budgetProfile,
  currentBudgetColumn: 0,
  currentExpenseOverride: null,
  relocationProfileId: ids.budgetProfile,
  relocationBudgetColumn: 0,
  relocationExpenseOverride: null,
  yearAdjustments: [],
  largePurchases: [],
  currentContributionProfileId: ids.contributionProfile,
  relocationContributionProfileId: ids.contributionProfile,
});

const firstOfMonth = (today: string, monthsBack: number) => {
  const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - monthsBack);
  return date.toISOString().slice(0, 10);
};
const lastOfMonth = (today: string, monthsBack: number) => {
  const date = new Date(`${firstOfMonth(today, monthsBack - 1)}T00:00:00Z`);
  date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
};

const ON_DEMAND = "opens on demand (a button, tab or panel)";
const NEEDS_A_PICK = "needs a chosen row or file first";

export const PAGES: ManifestPage[] = [
  {
    route: "/",
    file: "page.tsx",
    prefetch: [
      unread("netWorth.computeSummary"),
      hydrating("settings.getOnboardingStatus"),
    ],
    calls: [
      call("settings.getOnboardingStatus"),
      ...RECOMMENDATION_READS,
      call("savings.listEfundReimbursements"),
      call("savings.extraPaycheckRouting.list"),
      call("projection.computeCoastFire", selection),
      call("projection.getSimulationSummary", selection),
      call("projection.computeCoastFireSimulation", coastFirePeek),
      call("netWorth.computeSummary", targeting),
      call("investments.getLiveSinceSnapshot"),
      call("simplefin.listBalanceHistory", () => ({ days: 30 })),
      call("simplefin.listAccounts"),
      call("simplefin.listMatchableAccounts"),
      call("investments.computeSnapshotFlows", ({ year }) => ({
        since: `${year}-01-01`,
      })),
      call("investments.getCurrentBalances"),
      call("investments.computeSavingsThisYear"),
      call("budget.computeActiveSummary", none),
      call("budget.listApiActuals", none),
    ],
    notOnLoad: {
      "settings.getFirstRunState": "the first-run wizard only",
      "settings.getOidcStatus":
        "the sign-in settings only; fetches the OIDC issuer",
    },
  },
  {
    route: "/networth",
    file: "networth/page.tsx",
    calls: [
      call("netWorth.computeSummary", targeting),
      call("netWorth.listHistory", targeting),
      call("investments.getLiveSinceSnapshot"),
      call("projection.computeProjection", selection),
    ],
    notOnLoad: {
      "netWorth.computeComparison": ON_DEMAND,
      "netWorth.computeDetailedHistory": ON_DEMAND,
    },
  },
  {
    route: "/retirement",
    file: "retirement/page.tsx",
    prefetch: [unread("projection.computeProjection", {})],
    calls: [
      call("netWorth.listSnapshotTotals"),
      call("projection.getProjectionMetadata", selection),
      call("retirement.projectionOverrides.get", () => ({
        overrideType: "accumulation",
      })),
      call("retirement.projectionOverrides.get", () => ({
        overrideType: "decumulation",
      })),
      call("projection.computeCoastFire", selection),
      call("projection.computeWithdrawalBracketOptimizer", selection),
      call("projection.computeProjection", selection),
      call("projection.computeSimulation", selection),
      call("contribution.computeSummary", active),
      call("contribution.computeHighIncomeLine"),
    ],
    notOnLoad: {
      "projection.computeStrategyComparison": ON_DEMAND,
      "projection.computeStrategyAnalysis": ON_DEMAND,
      "projection.computeStressTest": ON_DEMAND,
      "projection.computeCoastFireSimulation": ON_DEMAND,
      "projection.getSimulationProgress": "polls a run in flight by its run id",
    },
  },
  {
    route: "/retirement/methodology",
    file: "retirement/methodology/page.tsx",
    calls: [],
  },
  {
    route: "/retirement/accumulation-methodology",
    file: "retirement/accumulation-methodology/page.tsx",
    calls: [],
  },
  {
    route: "/retirement/decumulation-methodology",
    file: "retirement/decumulation-methodology/page.tsx",
    calls: [],
  },
  {
    route: "/assets",
    file: "assets/page.tsx",
    prefetch: [unread("assets.computeSummary", {})],
    calls: [call("assets.computeSummary", none)],
  },
  {
    route: "/liabilities",
    file: "liabilities/page.tsx",
    calls: [
      call("mortgage.computeActiveSummary"),
      call("mortgage.mortgageLoans.list"),
      call("mortgage.mortgageExtraPayments.list"),
      call("debts.computeSummary"),
      call("debts.list"),
      call("simplefin.listLinkableLoans"),
      call("people.list"),
    ],
    notOnLoad: { "budget.listMortgageItemChoices": NEEDS_A_PICK },
  },
  { route: "/mortgage", file: "mortgage/page.tsx", calls: [] },
  {
    route: "/portfolio",
    file: "portfolio/page.tsx",
    prefetch: [unread("netWorth.computeSummary")],
    calls: [
      call("netWorth.computeSummary", targeting),
      call("investments.getLiveSinceSnapshot"),
      call("netWorth.listSnapshotTotals"),
      call("netWorth.listSnapshots", () => ({ page: 1, pageSize: 52 })),
      call("netWorth.portfolioSnapshots.getLatest"),
      call("investments.computeAccountInsights"),
      call("investments.getHoldingsOverview"),
      call("investments.listHoldingPeriods"),
      call("investments.listSnapshotSuggestions"),
      call("people.list"),
      call("jobs.list"),
      call("contribution.accounts.list"),
      call("performance.performanceAccounts.list"),
    ],
  },
  {
    route: "/performance",
    file: "performance/page.tsx",
    prefetch: [hydrating("performance.computeSummary")],
    calls: [
      call("performance.computeSummary"),
      call("retirement.returnRates.list"),
      call("people.list"),
      call("netWorth.portfolioSnapshots.getLatest"),
      call("investments.listPerformanceSuggestions", ({ year }) => ({ year })),
      call("investments.listBasisSuggestions", ({ year }) => ({ year })),
    ],
  },
  {
    route: "/historical",
    file: "historical/page.tsx",
    calls: [
      call("historical.computeSummary", none),
      call("people.list"),
      call("jobs.list"),
    ],
  },
  {
    route: "/brokerage",
    file: "brokerage/page.tsx",
    prefetch: [hydrating("brokerage.computeSummary")],
    calls: [
      call("brokerage.computeSummary"),
      call("brokerage.listGoals"),
      call("retirement.projectionOverrides.get", () => ({
        overrideType: "brokerage",
      })),
      call("retirement.projectionOverrides.listUnknownTypeNotes"),
      call("sync.getActiveBudgetApi"),
      call("performance.performanceAccounts.list"),
      call("projection.computeProjection", selection),
      call("contribution.computeSummary", active),
    ],
  },
  {
    route: "/savings",
    file: "savings/page.tsx",
    calls: [
      call("savings.computeSummary", none),
      call("savings.listEfundReimbursements"),
      call("savings.listApiBalances"),
      call("savings.getMonthlyHistory"),
      call("savings.extraPaycheckRouting.list"),
      call("savings.plannedTransactions.getSettlementSuggestions"),
      call("budget.listApiCategories", none),
      call("budget.computeActiveSummary", none),
      call("paycheck.computeSummary", active),
      call("sync.getActiveBudgetApi"),
    ],
  },
  {
    route: "/milestones",
    file: "milestones/page.tsx",
    calls: [call("milestones.getFirstReached"), ...MILESTONE_READS],
  },
  {
    route: "/house",
    file: "house/page.tsx",
    calls: [
      call("assets.computeSummary", none),
      call("assets.listPropertyTaxes"),
      call("mortgage.computeActiveSummary"),
      call("sync.getActiveBudgetApi"),
      call("simplefin.listLinkableLoans"),
    ],
  },
  {
    route: "/benchmarks",
    file: "benchmarks/page.tsx",
    prefetch: [unread("investments.computeComparison", {})],
    calls: [
      call("investments.computeComparison", none),
      call("investments.computeYearReturnRanges", ({ year }) => ({
        preset: "default",
        years: [year, year + 4, year + 14],
      })),
      call("investments.getSimulationGlidePaths"),
      call("paycheck.computeSummary", active),
      ...MILESTONE_READS,
    ],
  },
  {
    route: "/benchmarks/methodology",
    file: "benchmarks/methodology/page.tsx",
    calls: [],
  },
  { route: "/analytics", file: "analytics/page.tsx", calls: [] },
  {
    route: "/tax-optimization",
    file: "tax-optimization/page.tsx",
    prefetch: [unread("projection.computeTaxProjection", {})],
    calls: [
      call("projection.getProjectionMetadata", selection),
      call("projection.computeTaxProjection", selection),
      call("projection.computeRothConversionWhatIf", (ids) => ({
        ...selection(ids),
        mode: "optimize",
      })),
    ],
    notOnLoad: { "projection.computeWithdrawalStrategyComparison": ON_DEMAND },
  },
  {
    route: "/tax-buckets",
    file: "tax-buckets/page.tsx",
    prefetch: [hydrating("taxBuckets.computeBreakdown")],
    calls: [call("taxBuckets.computeBreakdown")],
    notOnLoad: { "projection.computeTaxBucketsAtRetirement": ON_DEMAND },
  },
  {
    route: "/taxes",
    file: "taxes/page.tsx",
    calls: [
      call("paycheck.computeSummary", active),
      call("investments.getRothIraInputs", taxYear),
    ],
  },
  {
    route: "/profiles",
    file: "profiles/page.tsx",
    prefetch: BUDGET_PREFETCH,
    ...BUDGET_CONTENT,
  },
  {
    route: "/budget",
    file: "budget/page.tsx",
    prefetch: BUDGET_PREFETCH,
    ...BUDGET_CONTENT,
  },
  {
    route: "/recommendations",
    file: "recommendations/page.tsx",
    calls: RECOMMENDATION_READS,
  },
  {
    route: "/contributions",
    file: "contributions/page.tsx",
    prefetch: [unread("contributionProfile.list")],
    calls: [
      ...RECOMMENDATION_READS,
      call("projection.computeCoastFire", selection),
      call("projection.computeCoastFireSimulation", coastFirePeek),
    ],
  },
  {
    route: "/paycheck",
    file: "paycheck/page.tsx",
    calls: [
      call("contributionProfile.getById", ({ contributionProfile }) =>
        contributionProfile != null ? { id: contributionProfile } : null,
      ),
      call("paycheck.computeSummary", active),
      call("contribution.computeSummary", active),
      call("contribution.computeHighIncomeLine"),
      call("contribution.accounts.list"),
      call("performance.performanceAccounts.list"),
      call("savings.extraPaycheckRouting.list"),
      call("people.list"),
      call("jobs.list"),
    ],
  },
  {
    route: "/expenses",
    file: "expenses/page.tsx",
    prefetch: [
      hydrating("budget.listApiCategories"),
      hydrating("budget.listApiActuals"),
    ],
    calls: [
      call("budget.listApiCategories", none),
      call("budget.listApiActuals", none),
      call("budget.computeActiveSummary", none),
      call("paycheck.computeSummary", active),
      call("sync.computeExpenseComparison", ({ today }) => ({
        currentStart: firstOfMonth(today, 0),
        currentEnd: today,
        priorStart: firstOfMonth(today, 1),
        priorEnd: lastOfMonth(today, 1),
      })),
    ],
  },
  {
    route: "/tools",
    file: "tools/page.tsx",
    calls: [
      call("projection.relocationScenarios.list"),
      call("people.list"),
      call("projection.computeRelocationAnalysis", relocation),
      call("projection.computeRelocationFiProjection", (ids) => ({
        ...relocation(ids),
        salaryProfileId: ids.salaryProfile,
        moveYear: null,
      })),
    ],
  },
  {
    route: "/upkeep/utilities",
    file: "upkeep/utilities/page.tsx",
    calls: [
      call("utilities.computeSummary"),
      call("utilities.listServices"),
      call("utilities.listBudgetApiCategories"),
      call("utilities.computeBudgetApiFeedPreview"),
    ],
  },
  {
    route: "/data-browser",
    file: "data-browser/page.tsx",
    prefetch: [hydrating("dataBrowser.listTables")],
    calls: [call("dataBrowser.listTables")],
    notOnLoad: {
      "dataBrowser.getColumns": NEEDS_A_PICK,
      "dataBrowser.getRows": NEEDS_A_PICK,
    },
  },
  {
    route: "/settings",
    file: "settings/page.tsx",
    calls: [call("budget.computeActiveSummary", none), call("people.list")],
    notOnLoad: Object.fromEntries(
      [
        "settings.taxData.listSectionSources",
        "settings.contributionLimits.list",
        "settings.taxBrackets.list",
        "settings.ltcgBrackets.list",
        "settings.irmaaBrackets.list",
        "settings.fplByHousehold.list",
        "settings.taxDataSync.getStatus",
        "settings.taxDataSync.computePreview",
        "settings.getOidcStatus",
        "settings.rbacGroups.get",
        "retirement.returnRates.list",
        "simplefin.getCollectionStats",
        "simplefin.listAccounts",
        "simplefin.listMatchableAccounts",
        "simplefin.listLinkableLoans",
        "simplefin.listReaddedAccounts",
        "sync.getPreview",
        "sync.getConnection",
        "tiingo.getStatus",
        "budget.listContributionAccountsForLinking",
      ].map((path) => [path, "another Settings tab"]),
    ),
  },
  {
    route: "/versions",
    file: "versions/page.tsx",
    calls: [
      call("version.list"),
      call("version.getRetention"),
      call("version.getSchedule"),
      call("version.getUpgradeBanner"),
    ],
    notOnLoad: {
      "version.getById": NEEDS_A_PICK,
      "version.getPreview": NEEDS_A_PICK,
      "version.listRestoreDataLoss": NEEDS_A_PICK,
      "version.listImportDataLoss": NEEDS_A_PICK,
    },
  },
  { route: "/help", file: "help/page.tsx", calls: [] },
];
