/**
 * Shared constants — single source of truth for values used across routers and calculators.
 * Avoids magic numbers scattered throughout the codebase.
 */

/** Milliseconds per day (24 * 60 * 60 * 1000). */
export const MS_PER_DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

export const MONTHS_PER_YEAR = 12;

// ---------------------------------------------------------------------------
// Withdrawal & Decumulation
// ---------------------------------------------------------------------------

/** Default safe withdrawal rate (the "4% rule"). */
export const DEFAULT_WITHDRAWAL_RATE = 0.04;

// ---------------------------------------------------------------------------
// Return Rates
// ---------------------------------------------------------------------------

/** Default nominal return rate fallback when no user-configured rate is available. */
export const DEFAULT_RETURN_RATE = 0.07;

/** Default annual inflation rate fallback when no user-configured rate is available. */
export const DEFAULT_INFLATION_RATE = 0.03;

// ---------------------------------------------------------------------------
// Income Thresholds
// ---------------------------------------------------------------------------

/** Savings rates are shown, and judged against their targets, to this many
 *  decimal places of a percent — whole percents, so 24.9% shows (and
 *  counts) as 25%. formatSavingsRate() and meetsRateTarget() both read it. */
export const SAVINGS_RATE_DECIMALS = 0;

// Default withdrawal splits are defined in src/lib/config/account-types.ts
// (derived from each account type's defaultWithdrawalSplit config property)

// ---------------------------------------------------------------------------
// Contribution Defaults
// ---------------------------------------------------------------------------

/** Fallback contribution rate when a contribution profile has a spec without a
 *  matching account or when income data is missing. Prevents the engine from
 *  silently contributing 0% for users who haven't fully configured their profile. */
export const FALLBACK_CONTRIBUTION_RATE = 0.25;

/** Fallback pay periods per year (biweekly) when a job's schedule can't be resolved. */
export const DEFAULT_PAY_PERIODS_PER_YEAR = 26;
// ---------------------------------------------------------------------------
// Distribution Tax Rates (defaults for new retirement scenarios)
// ---------------------------------------------------------------------------

export const DEFAULT_TAX_RATE_BROKERAGE = 0.15;

/** The Roth bracket target when none is set: stay in the 12% bracket. */
export const DEFAULT_ROTH_BRACKET_TARGET = 0.12;

// ---------------------------------------------------------------------------
// Wealth Score (Millionaire Next Door formula)
// ---------------------------------------------------------------------------

/** Age at which the wealth formula denominator stops decreasing. */
export const WEALTH_FORMULA_AGE_CUTOFF = 40;

/** Base denominator in (age × salary) / (BASE + yearsUntil40) × MULTIPLIER. */
export const WEALTH_FORMULA_BASE_DENOMINATOR = 10;

/** Multiplier applied to the wealth target formula. */
export const WEALTH_FORMULA_MULTIPLIER = 2;

/** Wealth score at or above which a household is a Prodigious Accumulator (PAW). */
export const WEALTH_TIER_PAW_MIN = WEALTH_FORMULA_MULTIPLIER;

/** Wealth score at or below which a household is an Under Accumulator (UAW) —
 *  half the expected amount, per The Millionaire Next Door. */
export const WEALTH_TIER_UAW_MAX = 0.5;

/** Performance data older than this many days is considered "Outdated". */
export const PERFORMANCE_STALE_DAYS = 14;

// ---------------------------------------------------------------------------
// IRS Limit Growth
// ---------------------------------------------------------------------------

/** Assumed annual growth rate for IRS contribution limits (fraction). Used
 *  when the `irs_limit_growth_rate` app-setting is unset. */
export const IRS_LIMIT_GROWTH_RATE = 0.02;

/** Sanity ceiling for a user-set `irs_limit_growth_rate` — enforced in the
 *  settings UI and clamped server-side on read (build-engine-payload.ts). */
export const IRS_LIMIT_GROWTH_RATE_MAX = 0.1;

// ---------------------------------------------------------------------------
// RMD / Excise Tax
// ---------------------------------------------------------------------------

/** IRS excise tax rate on a missed/shortfalled RMD (25% under SECURE 2.0). */
export const RMD_EXCISE_TAX_RATE = 0.25;

// ---------------------------------------------------------------------------
// Early-Access Ages (read by `src/lib/pure/accounts/early-access.ts`'s predicates)
// ---------------------------------------------------------------------------

/** Age at/after which separating from an employer grants penalty-free access
 *  to that employer's 401k/403b (IRC §72(t)(2)(A)(v), the "Rule of 55"). */
export const RULE_OF_55_AGE = 55;

/** Age retirement-account withdrawals become penalty-free (and, with the 5-year clock, Roth
 *  "qualified"). A plan year reads it by month, through `AGE_RULES.penaltyFree`; Tax Buckets
 *  reads it by the year's age. */
export const PENALTY_FREE_AGE = 59.5;

/** Years a Roth conversion must season before it's penalty-free to withdraw
 *  (each conversion has its own clock — IRS ordering rules, ROTH_CONVERSION_SEASONING_YEARS
 *  is applied per the user's tracked latest-conversion-year, conservatively). */
export const ROTH_CONVERSION_SEASONING_YEARS = 5;

/** Age HSA non-medical withdrawals stop incurring the 20% penalty (income tax still applies), charged
 *  through the plan year the owner reaches it. Qualified medical withdrawals are penalty- and tax-free at any age. */
export const HSA_NON_MEDICAL_PENALTY_AGE = 65;

/** 10% early-withdrawal penalty (IRC §72(t)) for every gated account type but HSA, whose
 *  non-medical penalty is `HSA_NON_MEDICAL_PENALTY_RATE`. */
export const EARLY_WITHDRAWAL_PENALTY_RATE = 0.1;

/** 20% penalty on HSA non-medical distributions before `HSA_NON_MEDICAL_PENALTY_AGE`
 *  (IRC §223(f)(4)), charged through the plan year the owner reaches it. */
export const HSA_NON_MEDICAL_PENALTY_RATE = 0.2;

// ---------------------------------------------------------------------------
// Withdrawal Strategy Defaults
// ---------------------------------------------------------------------------

/** Default withdrawal percentage shared by constant-percentage, Vanguard
 *  dynamic, and endowment withdrawal strategies. */
export const DEFAULT_STRATEGY_WITHDRAWAL_PERCENT = 0.05;

/** Default spending floor (as a fraction of the initial withdrawal amount)
 *  shared by the constant-percentage and endowment withdrawal strategies. */
export const DEFAULT_STRATEGY_FLOOR_PERCENT = 0.9;

/** Default rolling-average window (years) for the endowment withdrawal
 *  strategy: the engine, the server fallback and the UI all read it. */
export const DEFAULT_ENDOWMENT_ROLLING_YEARS = 10;

// ---------------------------------------------------------------------------
// Monte Carlo / Projection
// ---------------------------------------------------------------------------

/** Success rate at which a plan is "confident" (e.g. Coast FIRE reachability, strategy diagnosis). */
export const SIMULATION_CONFIDENCE_THRESHOLD = 0.9;

/** Default per-year return clamps for Monte Carlo trials (max 50% loss, max 100% gain), shared
 *  by the calculator's own default and the server fallback used when no preset is selected. */
export const SIMULATION_RETURN_CLAMP_MIN = -0.5;
export const SIMULATION_RETURN_CLAMP_MAX = 1.0;

/** A trial is "spending stable" if withdrawals stay at or above this fraction of the initial
 *  inflation-adjusted withdrawal in every decumulation year. */
export const SIMULATION_SPENDING_STABILITY_THRESHOLD = 0.75;

/** Alert when Lifetime Income Stability's "vs strategy" rate trails Portfolio Survival by
 *  more than this: that many trials last, yet cut a year's withdrawal below 75% of the
 *  strategy's own target. */
export const SIMULATION_STRATEGY_STABILITY_GAP_ALERT_THRESHOLD = 0.1;

/** The Simulation's default inflation spread around the plan's own rates: a Custom
 *  preset's, and the figure the methodology states. The engine reads a named preset's
 *  stored spread; the shipped Default and Aggressive rows equal this (test-pinned). */
export const DEFAULT_SIMULATION_INFLATION_RISK = { stdDev: 0.012 };

/** The least a year's price level can grow in a Simulation trial (1 + its inflation): only keeps
 *  a wild draw from reaching zero or below — not a floor on inflation, which would bias it up. */
export const SIMULATION_INFLATION_GROWTH_FLOOR = 0.5;

/** Default number of trials for a Monte Carlo simulation run. A true 90% success rate carries
 *  about ±1.3 points of noise at 500 trials, fine for a figure shown to whole points. */
export const SIMULATION_DEFAULT_TRIALS = 500;

/** Most Simulation worker threads, whatever the CPU count: each holds its own engine. */
export const SIMULATION_MAX_WORKERS = 8;
/** A Simulation worker idle this long stops, freeing its memory; the next range respawns it. */
export const SIMULATION_WORKER_IDLE_MS = 15 * 60 * 1000;

/** The Simulation presets; Custom is the household's own values. */
export const SIMULATION_PRESET_KEYS = [
  "aggressive",
  "default",
  "conservative",
  "custom",
] as const;
export type SimulationPresetKey = (typeof SIMULATION_PRESET_KEYS)[number];

/** The default simulation for the router, the Retirement page and the dashboard's peeks (which
 *  share the page's run only while these agree). Coast FIRE's probes run more trials: each is
 *  a yes/no at a 90% bar. */
export const DEFAULT_SIMULATION = {
  numTrials: SIMULATION_DEFAULT_TRIALS,
  coastFireTrials: 1000,
  preset: "default",
  taxMode: "advanced",
} as const;

/** The seed of compared runs (Coast FIRE probes, strategy variants, a
 *  year's return range): a difference is the change, not the draws. */
export const COMPARISON_SEED = 42;

/** React Query staleTime for projection queries (1 minute). */
export const PROJECTION_STALE_TIME_MS = 60_000;

/** Debounce delay applied to projection engine inputs before firing queries. */
export const PROJECTION_DEBOUNCE_MS = 600;

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/** Allocation tolerance — allocations summing within this of 1.0 are acceptable. */
export const ALLOCATION_TOLERANCE = 0.01;

/** A year's funding gap is unmet need only above the greater of these: NIIT
 *  and the LTCG recompute run after routing, so a $0.01 floor would flag UNMET
 *  NEED on every ordinary NIIT year. A real shortfall is a large share. */
export const SHORTFALL_MATERIALITY = {
  minimum: 50,
  shareOfNeed: 0.01,
} as const;

/** A share below this shows as 0% (whole-percent display) — too small to draw or mention. */
export const NEGLIGIBLE_SHARE = 0.005;

/** A share at or above this shows as 100% — treat it as all of it. */
export const FULL_SHARE = 0.995;

/** Dollar amounts closer than this are the same to the cent. */
export const HALF_CENT = 0.005;

/** Amortization loop stops when remaining balance drops below this. */
export const AMORTIZATION_BALANCE_TOLERANCE = 0.005;

/** Suppress overflow rounding noise below this dollar amount. */
export const OVERFLOW_TOLERANCE = 1;

/** Maximum sane effective tax rate (50%). */
export const MAX_EFFECTIVE_TAX_RATE = 0.5;

/** The largest tax multiplier a save takes and a read counts: three times today's tax. */
export const MAX_TAX_MULTIPLIER = 3;

/** Funding ratio above which an account is considered over the IRS limit (filters rounding noise). */
export const OVER_LIMIT_THRESHOLD = 1.005;

/** Change detection threshold for contribution warnings (1 cent). */
export const CHANGE_DETECTION_THRESHOLD = 0.01;

/** Ending balance mismatch warning: absolute floor in dollars. */
export const PERF_BALANCE_MISMATCH_ABS = 5;

/** Ending balance mismatch warning: relative threshold (0.01% of portfolio total). */
export const PERF_BALANCE_MISMATCH_PERCENT = 0.0001;

/** Performance checks: figures each stored to the cent can disagree by a
 *  cent through rounding alone — a gap must be larger to be flagged. */
export const PERF_CHECK_ROUNDING = 0.01;

/** Performance checks: a past year's ending is compared with its last
 *  snapshot only when that snapshot is this close to Dec 31 (an earlier
 *  one says nothing about the year's ending). */
export const PERF_YEAR_END_SNAPSHOT_DAYS = 7;

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Maximum extra mortgage payments to generate (50 years × 12 months). */
export const MAX_EXTRA_PAYMENTS = 600;

// ---------------------------------------------------------------------------
// Input Safeguards (engine hardening)
// ---------------------------------------------------------------------------

/** Return rates below -100% would produce negative balances. */
export const MIN_RETURN_RATE = -1;

/** Inflation rate's range: a hyperinflation guard (20%) and a deflation guard (-10%). */
export const MAX_INFLATION_RATE = 0.2;
export const MIN_INFLATION_RATE = -0.1;

/** The post-retirement raise's range: the engine clamps to it, a settings save refuses. */
export const MIN_POST_RETIREMENT_RAISE = -0.1;
export const MAX_POST_RETIREMENT_RAISE = 0.2;

/** Cap the brokerage ramp multiplier year to prevent unbounded growth. */
export const MAX_BROKERAGE_RAMP_YEARS = 40;

// ---------------------------------------------------------------------------
// RMD-aware Roth conversion smoothing
// ---------------------------------------------------------------------------

/** RMD smoothing's ceiling when enabled without `rmdSmoothingMaxBracketTarget`: a backstop
 *  for input that skips the UI (which seeds from `rothBracketTarget`). 24% stays below the
 *  two highest ordinary brackets. */
export const RMD_SMOOTHING_MAX_BRACKET_TARGET_FALLBACK = 0.24;

// ---------------------------------------------------------------------------
// Settings Forms
// ---------------------------------------------------------------------------

/** Tax years selectable/editable across bracket and limit settings editors: min to max. */
export const TAX_YEAR_MIN = 2020;
export const TAX_YEAR_MAX = 2040;

// ---------------------------------------------------------------------------
// Mortgage
// ---------------------------------------------------------------------------

/** Default closing costs assumption ($) for the refinance calculator. */
export const DEFAULT_REFI_CLOSING_COSTS = "5000";

// ---------------------------------------------------------------------------
// Loan Defaults (relocation large-purchase planning)
// ---------------------------------------------------------------------------

/** Default down payment, as a whole-number percent (20 = 20%). */
export const DEFAULT_LOAN_DOWN_PAYMENT_PERCENT = 20;

/** Default loan interest rate, as a whole-number percent (6.5 = 6.5%). */
export const DEFAULT_LOAN_RATE = 6.5;

/** Default loan term in years. */
export const DEFAULT_LOAN_TERM_YEARS = 30;

/** "Check against a pay stub": two figures within this are the same (the
 *  stub rounds to cents). */
export const PAYSTUB_TOLERANCE = 1;
/** Pay-stub check, federal withholding: the IRS tables round and employers
 *  round differently. */
export const PAYSTUB_WITHHOLDING_TOLERANCE = 3;
/** Pay-stub check: most deduction lines a gap is matched against (2^n
 *  subsets). */
export const PAYSTUB_MAX_LINES = 15;
