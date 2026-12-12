import type { AccountCategory } from "@/lib/config/account-types";
import type {
  ContributionMethod,
  ContributionScaling,
} from "@/lib/config/enum-values";
import type { ContributionSpecAccount } from "./contribution-spec-account";
import type { RetirementContributionSlice } from "./retirement-contribution-slice";

/** One contribution row from the paycheck data, as the engine projects it per account for
 *  years 1+, under its method and IRS limits. */
export type ContributionSpec = {
  /** Waterfall category this account maps to. */
  category: AccountCategory;
  /** Human-readable account name (e.g. "401k", "ESPP", "HSA"). */
  name: string;
  /** How contributions are defined. */
  method: ContributionMethod;
  /** A fraction of pay for percent_of_salary (0.16 = 16%), else dollars. */
  value: number;
  /** Share of total compensation this spec's job represents (0–1; 1.0 with one job).
   *  percent_of_salary computes `projectedSalary × salaryFraction × value`. */
  salaryFraction: number;
  /** percent_of_salary: this spec's pay as a share of the person's pay (below 1 when the bonus
   *  check doesn't take it, fromBonus); salaryFraction is re-derived from it yearly. Absent = 1. */
  personPayShare?: number;
  /** Periods per year (for fixed_per_period). Ignored for other methods. */
  periodsPerYear?: number;
  /** Current-year annual contribution (computed from value + salary/periods). */
  baseAnnual: number;
  /** Tax treatment of employee contributions. */
  taxTreatment: "pre_tax" | "tax_free" | "after_tax" | "hsa";
  /** Person who owns this contribution (for per-person salary tracking). */
  personId?: number | null;
  /** The owner's name: a label (the over-limit warning names its owners). */
  ownerName?: string;
  /** The spec's identity: its contribution account's id. */
  contributionAccountId: number;
  /** The account its money goes to. */
  account: ContributionSpecAccount;
  /** User's self-imposed annual contribution target (null = no cap). */
  targetAnnual?: number | null;
  /** Overflow allocation priority (lower = higher priority, 0 = default). */
  allocationPriority: number;
  /** Parent category from contribution account config (e.g. "Retirement", "Portfolio"). */
  parentCategory?: string;
  /** Account ownership type (from contribution_accounts). */
  ownership?: "individual" | "joint";
  /** Post-retirement contribution behavior (from performance_accounts). */
  retirementBehavior?:
    | "stops_at_owner_retirement"
    | "stops_when_last_retires"
    | "continues_after_retirement";
  /** How a dollar row's yearly amount grows (from performance_accounts; contribution-scaling.ts). */
  contributionScaling?: ContributionScaling;
  /** HSA coverage type (sizes the HSA limit); null/absent = none given. */
  hsaCoverageType?: string | null;
  /** Over its IRS limit: `value` and `baseAnnual` as configured (the spec's are capped), capped each
   *  year, the rest overflowing; with no `partYear`, year 0's late-year rule reads it. */
  configured?: { value: number; baseAnnual: number };
  /** Part years: the checks' `share`, year 0's checks `paid`; in `baseAnnual`'s money, `left` and `over`. */
  partYear?: Partial<
    Record<
      number,
      { share: number; paid?: number; left?: number; over?: number }
    >
  >;
  /** This row's share of its category's base-year employer money: the year's employer money held
   *  against the IRS limit is this share of what the engine credits (yearEmployerMatch). Absent = 0. */
  employerShare?: number;
  /** False for flat employer money (a set yearly amount, kept while contributions pause); absent = it depends on contributing. */
  matchNeedsContribution?: boolean;
  /** Auto Maximize: after year 0 the row takes its person's room left in its limit group, split
   *  among such rows by `weight` (year-0 money), times `part` (1; a gap year's cut scales it). */
  maximize?: { weight: number; part: number };
};

/** A mid-projection contribution profile switch: the contribution structure to swap in at its
 *  year. Salary overrides from profiles come separately, through perPersonSalaryOverrides. */
export type ProfileSwitch = {
  year: number;
  contributionSpecs: ContributionSpec[];
  employerMatchRateByCategory: Record<AccountCategory, number>;
  /** Base-year contributions per category: year 0's paycheck path, and every year's brokerage
   *  intentional-contribution detection. */
  baseYearContributions: Record<AccountCategory, number>;
  baseYearEmployerMatch: Record<AccountCategory, number>;
  employerMatchByParentCat?: Map<AccountCategory, Map<string, number>>;
  /** Contribution rate ceiling derived from this profile's total contributions / compensation. */
  contributionRate: number;
  /** This profile's base-year amounts and match over retirement money only, what Simple tax mode
   *  swaps in (simple-tax-mode.ts). Set by the payload; switches built elsewhere never reach Simple. */
  retirementOnly?: RetirementContributionSlice;
};
