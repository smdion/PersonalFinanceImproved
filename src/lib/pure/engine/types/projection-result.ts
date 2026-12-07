// Engine projection output types — year rows, phase results, and the full projection result.

import type { EnginePerson } from "./engine-person";
import type { GapYearDraw } from "./gap-year-draw";
import type { OwnerRmd, WorkingYearRmd } from "./rmd";
import type { EarnerPaychecks } from "../../paycheck/paycheck.types";
import type { IrsLimitYears } from "../../tax/stored-tax-year";
import type { AccountCategory } from "@/lib/config/account-types";
import type {
  TaxBuckets,
  AccountBalances,
  IndividualAccountInput,
} from "../../accounts/account-balances.types";
import type {
  BrokerageGoalDraw,
  BudgetYearOverride,
  OneTimeExpense,
  PlannedBrokerageDraw,
  PlannedBrokerageWithdrawal,
  RetirementYearOverride,
  LumpSum,
  UnchargedOneTimeExpense,
} from "./year-overrides";
import type {
  AccumulationDefaults,
  AccumulationOverride,
  ResolvedAccumulationConfig,
} from "./accumulation";
import type { AccumulationSlot, DecumulationSlot } from "./routing";
import type { BracketRoom } from "../withdrawal-routing/bracket-room";
import type { ContributionSpec, ProfileSwitch } from "./contribution-spec";
import type {
  DecumulationDefaults,
  DecumulationOverride,
  ResolvedDecumulationConfig,
} from "./decumulation";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";
import type { RunAccountFacts, YearRowBase } from "./year-account-view";

// --- Engine Input ---

/**
 * Full engine input: page-level defaults plus per-year overrides (only changed fields), resolved
 * sticky-forward per field each year; accumulation and decumulation project in one pass.
 */
export type ProjectionInput = {
  /** Notes from building this input (shown with the result's warnings). */
  inputWarnings?: string[];
  /** Where in `inputWarnings` the notes describing the accounts sit. */
  accountNoteAt?: number[];
  // --- Defaults (from Projection Assumptions) ---
  accumulationDefaults: AccumulationDefaults;
  decumulationDefaults: DecumulationDefaults;

  /** Spending that ends: a loan paid off (expense-endings.ts). */
  expenseEndings?: ExpenseEnding[];
  // --- Per-year overrides ---
  /**
   * Accumulation overrides, sorted by year. Each entry's fields are
   * sticky-forward (persist until the next override for that field).
   * Used during years where age < retirementAge.
   */
  accumulationOverrides: AccumulationOverride[];

  /**
   * Decumulation overrides, sorted by year. Same sticky-forward semantics.
   * Used from `retirementYear` on.
   */
  decumulationOverrides: DecumulationOverride[];

  // --- Person / salary ---
  /** The primary person's age in the first year (householdTimeline). */
  currentAge: number;
  /** The first year of withdrawals: the last earner's retirement year. */
  retirementYear: number;
  /** Each earner's months of `retirementYear` still worked (personId → 0–12, UD-02; year 0's
   *  inside its months left): it spends after the last earner's (`yearSpendingShare`). Absent = none. */
  retirementYearWorkMonths?: Record<number, number>;
  /** Each earner whose work starts in year 0 (the as-of year): personId → its months before (0–11). */
  firstYearJobStarts?: Record<number, number>;
  /** Year-0 pay of jobs ended before the as-of day, of people with no job followed (personId → $). */
  firstYearWagesBefore?: Record<number, number>;
  /** Each earner's followed job's federally taxable other pay for year 0, at year-0 salary. */
  otherWagesByPerson?: Record<number, number>;
  /** Each earner's own retirement year (personId → year). Someone retiring
   *  before `retirementYear` has no pay from then and their contributions
   *  stop, while the accumulation handler runs on for the others. */
  retirementYearByPerson?: Record<number, number>;
  /** Each earner's Paycheck page input, with its limits' and withholding tables' years. */
  paychecks?: EarnerPaychecks;
  /** The working budget's contribution lines, a year, in today's dollars. */
  budgetContributionLines: number;
  /** The projection's last year, its last row (the last person's end age). */
  projectionEndYear: number;
  currentSalary: number;
  salaryGrowthRate: number;
  /** Each person's own raise rate, by person id, for per-person salaries
   *  (`salaryByPerson`); a person missing here grows at `salaryGrowthRate`.
   *  A scenario that sets one household rate leaves this undefined. */
  salaryGrowthRateByPerson?: Record<number, number>;
  salaryCap: number | null;
  salaryOverrides: RetirementYearOverride[];
  /** Per-person starting salaries (personId → annual), summing to currentSalary; lets per-person
   *  salary overrides affect only that person's specs. */
  salaryByPerson?: Record<number, number>;
  /** Whose pay the salary is with no `salaryByPerson`: one earner's, or the primary's. */
  salaryPersonId?: number;
  /** Per-person salary overrides. Each entry overrides a specific person's
   *  salary for a given year. Takes precedence over salaryOverrides (which
   *  are household-level). Sticky-forward per person. */
  perPersonSalaryOverrides?: {
    personId: number;
    year: number;
    value: number;
  }[];
  /** Per-year budget overrides (monthly, today's dollars). Sticky-forward. */
  budgetOverrides: BudgetYearOverride[];
  /**
   * Each person's whole years at work (`start` null = working now, `end` null = no end). Outside
   * them pay, contributions and match stop while salary keeps growing. Absent = always working.
   */
  workingYearsByPerson?: Record<
    number,
    { start: number | null; end: number | null }
  >;

  // --- IRS limits ---
  /**
   * Inputs for the IRS-limit caps (contribution-caps.ts): each stored year's limit record (a year
   * reads its own, grown at limitGrowthRate), people whose Dec 31 ages set catch-ups, and the
   * household's limited accounts.
   */
  irsLimitCaps: IrsLimitYears & {
    /** The household's filing status — married filers share a family HSA
     *  limit and can fund a spousal IRA. Required here even where the
     *  engine's own `filingStatus` is left out. */
    filingStatus: string;
    people: { id: number; birthYear: number | null }[];
    accounts: {
      personId: number | null;
      accountType: string;
      hsaCoverageType: string | null;
    }[];
  };
  /** How fast IRS limits grow annually (e.g. 0.02 = 2%/year). */
  limitGrowthRate: number;

  // --- Employer match ---
  /** Employer match as rate of salary per category (for salary-linked growth). */
  employerMatchRateByCategory: Record<AccountCategory, number>;
  /** Employer match broken down by category → parentCategory → amount.
   *  Used to distribute match only to individual accounts from the correct parentCategory. */
  employerMatchByParentCat?: Map<AccountCategory, Map<string, number>>;

  // --- Per-account contribution specs (from paycheck/contributions page) ---
  /**
   * Per-account contribution specs; years 1+ then compute per account: percent_of_salary follows
   * salary, fixed ones IRS limit growth; tax-advantaged ones cap at IRS limits, overflow to brokerage.
   */
  contributionSpecs?: ContributionSpec[];

  /**
   * Future-year contribution profile switches (specs, employer match), sorted by year. Profile
   * salary overrides arrive through perPersonSalaryOverrides.
   */
  profileSwitches?: ProfileSwitch[];

  // --- Real contribution amounts for base year ---
  /** Actual per-category contributions from paycheck data. Used for year 0
   *  instead of salary × rate, which can create artificial overflow when
   *  the blended rate + waterfall doesn't match granular account elections. */
  baseYearContributions?: Record<AccountCategory, number>;
  /** Actual per-category employer match amounts for the base year. */
  baseYearEmployerMatch?: Record<AccountCategory, number>;

  // --- Brokerage contribution ramp ---
  /** Annual increase to brokerage contributions ($X/year). Year N gets +ramp×N added. */
  brokerageContributionRamp?: number;

  // --- Brokerage goals (pre-retirement withdrawals) ---
  /** Brokerage goals with planned withdrawal years — processed during accumulation. */
  brokerageGoals?: {
    id: number;
    name: string;
    targetAmount: number;
    targetYear: number;
    priority: number;
  }[];
  /** Planned withdrawals from the Portfolio brokerages, by year. */
  brokerageWithdrawals?: PlannedBrokerageWithdrawal[];
  oneTimeExpenses?: OneTimeExpense[];

  // --- Starting money ---
  /** The ledger's opening state, the one starting input: every account part
   *  with its money and basis (synthetic parts where no account is held). */
  individualAccounts: IndividualAccountInput[];

  // --- Expenses & return rates ---
  annualExpenses: number;
  /** Expense growth rate during accumulation (pre-retirement). */
  inflationRate: number;
  /** Expense growth rate during decumulation (post-retirement).
   *  Typically higher than pre-retirement due to healthcare costs.
   *  Falls back to inflationRate if not provided. */
  postRetirementInflationRate?: number;
  /** A Simulation trial's yearly inflation shocks, added to both rates
   *  (engine/inflation-path.ts). Absent = the plan's rates every year. */
  inflationShocks?: readonly number[];
  /** Age-indexed return rates (from return_rate_table). */
  returnRates: { label: string; rate: number }[];
  /** Social Security annual income from ssStartAge; ignored with socialSecurityEntries. */
  socialSecurityAnnual: number;
  /** Age Social Security income begins (default 67); ignored with socialSecurityEntries. */
  ssStartAge: number;
  /** Per-person entries; when provided, they override socialSecurityAnnual and ssStartAge. */
  socialSecurityEntries?: {
    personId: number;
    personName: string;
    annualAmount: number;
    /** Age of THIS person (not household avg) when SS begins. */
    startAge: number;
    /** This person's birth year, checked against `people`; the RMD start age reads it. */
    birthYear: number;
    /** From the worker's claim month (`month` 1–12) on, in place of `annualAmount`: own plus a spousal excess (42 USC 402(b), (r)). */
    fromSpouseFiling?: { year: number; month: number; annualAmount: number };
    /** Their stored spouse (people.spouse_person_id), for the RMD's `spousePair`; absent = none. */
    spousePersonId?: number;
  }[];
  /** The primary person's birth year, for the RMD start age (SECURE 2.0); omitted, no RMDs. */
  birthYear?: number;
  /** Stock share of the portfolio (0–1) by age, from the allocation glide
   *  path (lib/pure/simulation/stock-share.ts) — what VPW sizes its percentage by.
   *  Absent: no allocation, the strategy's own stock share applies. */
  stockShareByAge?: Record<number, number>;
  /** Filing status — used for accurate SS taxation and LTCG brackets.
   *  When omitted, falls back to flat 85% SS taxation and flat LTCG rate. */
  filingStatus?: ReturnFilingStatus;
  /** IRMAA awareness: conversions stop at the next cliff (the surcharge is always computed). */
  enableIrmaaAwareness?: boolean;
  /** IRMAA surcharges are paid on top of the retirement budget (a year's
   *  need rises by the surcharge) rather than sitting inside it. Only the
   *  income-based surcharge: base Part B and D premiums aren't modeled. */
  irmaaOnTopOfBudget?: boolean;
  /** In a gap year (gap-year-draw.ts) nobody saves. */
  gapYearStopSaving?: boolean;
  /** False: a gap year doesn't draw; spending is cut to what's coming in. */
  gapYearDraws?: boolean;
  /** The primary person: an account with no owner counts toward their RMD. */
  primaryPersonId?: number;
  /** When true, cap Roth conversions to stay below the next IRMAA cliff (default: true when IRMAA awareness is on). */
  irmaaAwareRothConversions?: boolean;
  /** Enable ACA subsidy awareness (pre-65): report MAGI headroom below the subsidy cliff and warn when a year crosses it; never caps MAGI. */
  enableAcaAwareness?: boolean;
  /** Household size for ACA FPL calculation (none sent: `acaHouseholdSize`). */
  householdSize?: number;
  /** The household's people, one person included; EnginePerson says each field. */
  people: EnginePerson[];
  /** Per-person birth years (IRMAA when ANY is ≥65, ACA when ALL are <65);
   *  without them, ages come from `currentAge`. */
  perPersonBirthYears?: number[];
  /** The Retirement budget (today's $): spending resets to it, inflated, at retirement. */
  decumulationAnnualExpenses: number;
  /** Rate-Seeded: seed the first decumulation year's spending from `withdrawalRate × balance`
   *  instead of the budget or a year-1 override; later years run the strategy as usual. */
  rateSeededDecumulationYear1?: boolean;
  asOfDate: Date;
};

// --- Engine Output ---

/** A budget line that stops: its share of each phase's budget, from `year`
 *  on. Zero for a phase whose spending was typed in, not built from lines. */
export type ExpenseEnding = {
  year: number;
  accumulation: number;
  decumulation: number;
};

/** Year projection for the accumulation phase (pre-retirement). */
export type EngineAccumulationYear = YearRowBase & {
  year: number;
  age: number;
  phase: "accumulation";
  projectedSalary: number;
  /** Each earner's salary by person id (not in it: none; absent: whose isn't said). */
  projectedSalaryByPerson?: Record<number, number>;
  /** Projected annual expenses (inflated or budget-overridden). */
  projectedExpenses: number;
  hasSalaryOverride: boolean;
  /** Pro-rate fraction for year 0 (e.g. 0.833 = 10 of 12 months remaining). null for full years. */
  proRateFraction: number | null;
  /** Total target contribution (salary × effective contribution rate). */
  targetContribution: number;
  /** The year's resolved settings and its lump sums (helpers.ts builds it). */
  config: ResolvedAccumulationConfig & { lumpSums: LumpSum[] };
  /** Per-account routing breakdown. */
  slots: AccumulationSlot[];
  /** Total employee contributions across all accounts. */
  totalEmployee: number;
  /** Total employer match across all accounts. */
  totalEmployer: number;
  /** Total Roth contributions across all accounts. */
  totalRoth: number;
  /** Total Traditional contributions across all accounts. */
  totalTraditional: number;
  /** Scale factor applied by the contribution rate ceiling (1 = no cap, <1 = capped). null when no ceiling applied. */
  rateCeilingScale: number | null;
  /** Amount that overflowed to brokerage (beyond tax-advantaged space). */
  overflowToBrokerage: number;
  /** Additional brokerage contribution from annual ramp ($X × year index). */
  brokerageRampContribution: number;
  /** Total IRS-limited space this year. */
  totalTaxAdvSpace: number;
  /** Brokerage goal withdrawals processed this year (during accumulation). */
  brokerageGoalWithdrawals: BrokerageGoalDraw[];
  /** This year's planned brokerage withdrawals (absent with none). */
  brokerageWithdrawals?: PlannedBrokerageDraw[];
  /** Set when a paycheck is gone and pay didn't cover the budget: what came
   *  out of the accounts (gap-year-draw.ts). */
  gapDraw?: GapYearDraw;
  /** Each owner's RMD taken this year, before withdrawals start; absent with none due. */
  rmd?: WorkingYearRmd;
  /** Nobody saved this year. Set with `gapDraw`. */
  savingStopped?: boolean;
  /** Retirement money at end of year: every account minus the
   *  Portfolio-parented ones (savings outside retirement accounts) — what
   *  retirement answers count (depletion, success, nest egg). */
  retirementBalance: number;
  /** Every account at end of year, Portfolio included, for net-worth views only. In a row
   *  narrowed to one parent (filterYearByParentCategory) it is that view's accounts. */
  allAccountsBalance: number;
  /** Balance breakdown by tax bucket. */
  balanceByTaxType: TaxBuckets;
  /** Balance breakdown by account category (401k/IRA split tracked separately). */
  balanceByAccount: AccountBalances;
  /** The return rate applied this year (effective, after pro-rating for year 0). */
  returnRate: number;
  /** The annualized return rate (compound-derived from partial-year return for year 0, otherwise same as returnRate). */
  annualizedReturnRate: number;
  /** Per-year warnings (cap hits, overflow, redistribution). */
  warnings: string[];
};

/** Year projection for the decumulation phase (post-retirement). */
export type EngineDecumulationYear = YearRowBase & {
  year: number;
  age: number;
  phase: "decumulation";
  /** The share of its year a retirement year spends (`yearSpendingShare`: UD-01 for year 0, 0 past
   *  mid-December; UD-02 after its work months). null for a whole year. */
  proRateFraction: number | null;
  /** Projected annual expenses. Reactive strategies overwrite it with their target (use
   *  `budgetOnlyExpenses` for the budget); with `withdrawalSized` it is the gross withdrawal
   *  (use `spending`). */
  projectedExpenses: number;
  /** What the household spends this year: what the withdrawal delivered
   *  after tax and penalty, less what it reinvested (`reinvested`),
   *  plus Social Security. Every "spending" / "expenses" reader reads this. */
  spending: number;
  /** The strategy sized the gross portfolio withdrawal and Social Security
   *  comes on top (the household's switch off). */
  withdrawalSized: boolean;
  /** The budget trajectory (growth + per-year overrides, never a strategy's adjustment); "vs
   *  Budget" comparisons read this. Equals `projectedExpenses` for Fixed. */
  budgetOnlyExpenses: number;
  /** Brokerage (Portfolio-category) contributions that continue post-retirement. */
  brokerageContribution: number;
  /** Brokerage ramp amount continuing post-retirement. */
  brokerageRampContribution: number;
  /** Target annual withdrawal (portfolio × withdrawal rate). */
  targetWithdrawal: number;
  /** The need grossed up for its tax, not capped at the balance (`targetWithdrawal` when met). */
  grossedUpNeed: number;
  /** The year's resolved settings and its lump sums (helpers.ts builds it). */
  config: ResolvedDecumulationConfig & { lumpSums: LumpSum[] };
  /** Per-account withdrawal breakdown. */
  slots: DecumulationSlot[];
  /** Total amount withdrawn across all accounts. */
  totalWithdrawal: number;
  /** Total Roth withdrawals (tax-free). */
  totalRothWithdrawal: number;
  /** Total Traditional withdrawals (taxable). */
  totalTraditionalWithdrawal: number;
  /** Tax on this year's withdrawals, as the draw was sized for it; what a conversion adds is its own. */
  taxCost: number;
  /** Tax on the taxable share of Social Security (part of `taxCost`) — owed whether or not anything
   *  is withdrawn, so it's left out of `effectiveTaxRate` and shown on its own line. */
  ssTaxCost: number;
  /** Bracket-estimated effective tax rate on this year's withdrawals (0–1). */
  effectiveTaxRate: number;
  // --- Diagnostic fields (for debugging withdrawal calculations) ---
  /** Social Security income for this year (0 if not yet started). */
  ssIncome: number;
  /** Per-person SS income breakdown (populated when socialSecurityEntries is provided). */
  ssIncomeByPerson?: { personId: number; personName: string; amount: number }[];
  /** A split year's work months' share of its year (the plan's share less `proRateFraction`). */
  workShare?: number;
  /** A split year's work-months pay (UD-02), never drawn for spending; `byPerson` (by person id) when each one's pay is tracked. */
  workPay?: { total: number; byPerson?: Record<number, number> };
  /** Year 0 as the retirement year, paid, but with no job ending in it: retired all year, pay left out. */
  payLeftOut?: true;
  /** What a split year's work months put in at its start: its parts' credits summed; absent with none. */
  workContributions?: { employee: number; employer: number };
  /** After-tax expense need (projectedExpenses - ssIncome; with `withdrawalSized`, what the fixed withdrawal delivers after tax). */
  afterTaxNeed: number;
  /** Gross-up multiplier: 1 / (1 - effectiveTaxRate). */
  grossUpFactor: number;
  /** Fraction of portfolio in pre-tax accounts (drives tax rate weighting). */
  estTraditionalPortion: number;
  /** Bracket filling's target bracket: ceiling, other taxable income and Traditional room. */
  bracketRoom?: BracketRoom;
  /** This year's standard deduction grown from its vintage (`growAmount`), matching
   *  `bracketRoom`; read this, not the ungrown `engineSettings.standardDeduction`. */
  standardDeduction?: number;
  /** How the need beyond Traditional's bracket-fill target was sourced, in draw order, at each
   *  tier's cost (`RouteResult.tierBreakdown`). bracket_filling only; else undefined/empty. */
  discretionaryTierBreakdown?: {
    source: "roth" | "brokerage" | "hsa";
    costRate: number;
    amount: number;
    /** Brokerage: `costRate` includes the 3.8% Medicare surtax. */
    includesNiit?: true;
  }[];
  /** The two zero-cost tiers' capacity this year before ordering or drawing, visible even when
   *  untouched (`freeDrawCapacities`). bracket_filling only; undefined otherwise. */
  rothBasisCapacity?: number;
  brokerageZeroLtcgCapacity?: number;
  /** The need (a `withdrawalSized` year's: gross) less what was delivered, plus IRMAA on top
   *  left unpaid; never the router's gross shortfall. Includes need left to avoid penalized money. */
  unmetNeed?: number;
  /** The one verdict on whether `unmetNeed` is a material shortfall (`unmetNeed` can carry
   *  rounding residue); UI alerting keys off this (`SHORTFALL_MATERIALITY`). */
  unmetNeedMaterial?: boolean;
  /** The bar `unmetNeedMaterial` uses: $50 or 1% of the year's need, whichever is greater. Also
   *  what counts as "no money left" for the plan judge (plan-outcome.ts): one threshold, set here. */
  shortfallMaterialityFloor?: number;
  /** Part of `unmetNeed` due to excluding penalty-exposed money: routing's share, in the unmet
   *  need's dollars. Overlaps `nonRetirementShortfall`: each is ≤ `unmetNeed`, never summed. */
  penaltyAvoidedShortfall?: number;
  /** Part of `unmetNeed` due to excluding Portfolio-parented money: routing's share, in the unmet
   *  need's dollars. Overlaps `penaltyAvoidedShortfall`: each is ≤ `unmetNeed`, never summed. */
  nonRetirementShortfall?: number;
  /** Early-withdrawal penalty charged this year; nonzero only when penalized money was drawn.
   *  Not in `taxCost` (`ComputeTaxFromSlotsResult`). */
  penaltyCost?: number;
  /** What the withdrawals delivered to spend after tax and penalty (totalWithdrawal − taxCost −
   *  penaltyCost); compare with `afterTaxNeed`. */
  deliveredAfterTax?: number;
  /** Retirement money (HSA aside) still locked by early-withdrawal rules and not opted into a
   *  penalized draw. Undefined without per-account tracking. */
  penaltyLockedStillExcluded?: number;
  /** Debug: pre-withdrawal per-account balances (what the router sees). */
  preWithdrawalAcctBal?: AccountBalances;
  /** Retirement money at end of year: every account minus the
   *  Portfolio-parented ones (savings outside retirement accounts) — what
   *  retirement answers count (depletion, success, nest egg). */
  retirementBalance: number;
  /** Every account at end of year, Portfolio included, for net-worth views only. In a row
   *  narrowed to one parent (filterYearByParentCategory) it is that view's accounts. */
  allAccountsBalance: number;
  /** Balance breakdown by tax bucket. */
  balanceByTaxType: TaxBuckets;
  /** Balance breakdown by account category (401k/IRA split tracked separately). */
  balanceByAccount: AccountBalances;
  /** The return rate applied this year. */
  returnRate: number;
  /** The annualized return rate (same as returnRate in decumulation — no pro-rating). */
  annualizedReturnRate: number;
  // --- RMD fields ---
  /** Required Minimum Distribution amount for this year (0 if not applicable). */
  rmdAmount: number;
  /** Per-person RMDs (`OwnerRmd`). */
  rmdByPerson?: OwnerRmd[];
  /** Traditional dollars routing took from the wrong owner's accounts,
   *  moved to fall on the right owner's for their RMD. No change in income.
   *  Absent when nothing moved. */
  rmdReassignedAmount?: number;
  /** Household-level Uniform Lifetime divisor when `rmdByPerson` isn't populated (a run with no
   *  real account): `rmdAmount = priorYearEndTradBalance / rmdDivisor`. */
  rmdDivisor?: number;
  /** Prior-year-end Traditional balance the household-level RMD divided (with `rmdDivisor`). */
  priorYearEndTradBalance?: number;
  /** True if the RMD forced additional Traditional withdrawals beyond what routing chose. */
  rmdOverrodeRouting: boolean;
  /** Part of `rmdAmount` that couldn't be distributed (25% excise exposure); Portfolio-parented
   *  balances don't count toward capacity (`RmdEnforcementResult.rmdShortfallAmount`). */
  rmdShortfallAmount: number;
  /** RMD-forced money past need, tax and an own-year IRMAA charge it paid, reinvested or spent per `rmdExcessHandling`. */
  rmdExcessAmount: number;
  /** What the year reinvested in Retirement brokerages: the RMD's excess (0 on "spend") and Social Security past need + tax. */
  reinvested: { rmd: number; socialSecurity: number };
  /** Part of the household RMD-smoothing target not converted (`rmd-smoothing.ts`); undefined
   *  when smoothing is off or had nothing to convert. */
  rmdSmoothingShortfall?: number;
  /** Total QCD this year (0 unless `qcdMaximize` and an eligible RMD); satisfies that much of
   *  `rmdAmount` untaxed (approximation in `qcd.ts`). */
  qcdAmount: number;
  /** Per-person QCD breakdown, when nonzero. */
  qcdByPerson?: { personId: number; qcdAmount: number }[];
  // --- SS Tax fields ---
  /** Taxable Social Security (IRS provisional income formula), the year's conversion counted. */
  taxableSS: number;
  // --- LTCG fields ---
  /** Effective LTCG tax rate used for brokerage withdrawals this year (0%, 15%, or 20%). */
  ltcgRate: number;
  // --- Roth Conversion fields ---
  /** Amount converted from Traditional → Roth this year. */
  rothConversionAmount: number;
  /** All the tax the conversion adds (its gains tax and NIIT too), paid from Retirement brokerage. */
  rothConversionTaxCost: number;
  /** True when the `irmaaAwareRothConversions` clamp reduced this year's conversion; undefined
   *  otherwise. No numeric field changes. */
  rothConversionIrmaaCapped?: boolean;
  // --- Spending strategy fields ---
  /** Strategy action taken this year (e.g. 'increase', 'decrease', 'skip_inflation', 'floor_applied'). */
  strategyAction: string | null;
  // --- NIIT (Net Investment Income Tax, 3.8% surtax) ---
  /** The year's NIIT (3.8% × min(gains, MAGI − threshold)), in `taxCost` + `rothConversionTaxCost`. */
  niitAmount: number;
  // --- IRMAA fields ---
  /** Annual IRMAA surcharge, for everyone 65+ together (already multiplied
   *  by that count). 0 below tier 1, or with no filing status (Simple mode). */
  irmaaCost: number;
  /** What of `irmaaCost` is charged on top of the budget (a part the year can't pay is in `unmetNeed`); absent when none. */
  irmaaPaid?: number;
  // --- ACA fields ---
  acaStatus: "kept" | "lost" | "not_checked";
  /** @deprecated `acaStatus === "kept"`, kept for API clients; read `acaStatus`. */
  acaSubsidyPreserved: boolean;
  /** MAGI headroom below ACA cliff ($0 if not applicable). */
  acaMagiHeadroom: number;
  /** Per-year notes (cap hits, RMDs, ACA); never the year's unmet need (`unmetNeed`). */
  warnings: string[];
};

/** A single year in the engine projection — either accumulation or decumulation. */
export type EngineYearProjection =
  EngineAccumulationYear | EngineDecumulationYear;

/** Full result from the contribution/distribution engine. */
export type ProjectionResult = RunAccountFacts & {
  /** Year-by-year projection covering accumulation + decumulation. */
  projectionByYear: EngineYearProjection[];
  /** The first year where overflow to brokerage occurs during accumulation. */
  firstOverflowYear: number | null;
  firstOverflowAge: number | null;
  firstOverflowAmount: number | null;
  /** The first year retirement money runs out (retirementBalance < $1;
   *  null if it never does). A balance fact — unmet spending while money
   *  remains is a shortfall, not depletion. */
  retirementDepletionYear: number | null;
  retirementDepletionAge: number | null;
  /** Sustainable annual withdrawal at retirement (portfolio × withdrawal rate).
   *  Not what any strategy actually spends — a reference "4%-rule-style" figure. */
  sustainableWithdrawal: number;
  /** Stated retirement need (decumulationAnnualExpenses) inflated to the first decumulation year,
   *  before any strategy adjusts it; null when the plan never retires. Checks spending against real need. */
  firstDecumulationYearStatedNeed: number | null;
  /** Per-account depletion tracking: first year each account category hits zero. */
  accountDepletions: {
    category: AccountCategory;
    subType?: "traditional" | "roth";
    depletionYear: number;
    depletionAge: number;
  }[];
  undrawnBrokerageWithdrawals?: PlannedBrokerageWithdrawal[]; // no working year
  unchargedOneTimeExpenses?: UnchargedOneTimeExpense[];
  warnings: string[];
};
