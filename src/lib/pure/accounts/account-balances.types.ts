/** The engine's account inputs and per-year balances (tax buckets,
 *  individual accounts). */

import type { AccountCategory } from "@/lib/config/account-types";
import type { AccountBalance } from "@/lib/config/account-types.types";
import type { PortfolioTaxType } from "@/lib/config/enum-values";
import type { EligibilityReason } from "@/lib/config/eligibility-reason";
import type { SeparationSource } from "@/lib/pure/accounts/separation-year";
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";
import type { ConversionLayer } from "@/lib/pure/accounts/early-access";
import type { Birth } from "@/lib/pure/household/age";

/** One account part's identity in the engine's ledger and on its per-account
 *  rows. Opaque: compared only for equality, built only by `account-part.ts`. */
export type AccountKey = string & { readonly __brand: "AccountKey" };

export type RothBasisMeta = {
  year: number;
  contributionBasis: number;
  conversionBasis: number;
  latestConversionYear: number | null;
  /** `conversionBasis` by conversion, oldest first, as read from the stored rows. */
  conversionLayers: readonly ConversionLayer[];
  isSeeded: boolean;
  /** The stored figures below zero that read as 0 (`readStoredRothBasis`). */
  belowZero?: BasisBelowZero;
  /** `Date` server-side, ISO `string` once serialized to the client (no superjson);
   *  nothing in this module or the projection reads it. */
  updatedAt: Date | string;
};

export type RuleOf55Status = {
  eligible: boolean | null; // null = unknown (no separation data)
  separationYear: number | null;
  source: SeparationSource;
  /** Only when source is "active": the earliest known non-speculative future endDate
   *  among linked jobs, capping the "at retirement" assumed separation; else null. */
  knownFutureSeparationYear: number | null;
};

/** Per-tax-bucket breakdown used throughout retirement projection */
export type TaxBuckets = {
  preTax: number;
  taxFree: number;
  hsa: number;
  afterTax: number;
  /** Cost basis of after-tax (brokerage) holdings. Only gains (afterTax - afterTaxBasis) are taxable on withdrawal. */
  afterTaxBasis: number;
};

/**
 * Per-account balances by waterfall category and tax treatment (401k and IRA
 * kept apart). Each entry's shape follows its type's `balanceStructure` config.
 */
export type AccountBalances = Record<AccountCategory, AccountBalance>;

/** Individual account input for per-account engine tracking. */
export type IndividualAccountInput = {
  /** Display name (e.g. "Alice HSA", "Bob Roth IRA"). */
  name: string;
  /** The account's performance account, only when this part has exactly one. */
  performanceAccountId?: number;
  /** The part's snapshot row (`portfolio_accounts.id`, its first when rows
   *  merge), only when it has no one performance account: one snapshot's id. */
  portfolioAccountId?: number;
  /** Waterfall category this account belongs to. */
  category: AccountCategory;
  /** The part's tax type: one its category books (`bookedTaxType`). */
  taxType: PortfolioTaxType;
  /** Raw account type from DB (e.g. "401k", "IRA Traditional", "ESPP"). */
  accountType?: string;
  /** Starting balance from portfolio snapshot. */
  startingBalance: number;
  /** The household's chosen account for reinvested RMD money (Retirement
   *  settings) — resolved by the payload; at most one account. */
  rmdExcessTarget?: boolean;
  /** Absent: held. "declared"/"spec": a held part's $0 sibling, or a
   *  contribution's own $0 part, shown once it holds money; "projected": the
   *  projection-only Retirement brokerage; "synthetic": no account, no rows. */
  origin?: "declared" | "spec" | "projected" | "synthetic";
  /** The contribution account whose own part this is, when it is linked to
   *  no performance account (`contrib:`). */
  contributionAccountId?: number;
  /** Starting cost basis (brokerage-type accounts), from the account's own
   *  `cost_basis`. Absent: the engine shares the aggregate basis out by
   *  balance. */
  startingBasis?: number;
  /** Owner person name (from DB lookup). */
  ownerName?: string;
  /** Owner person ID (from DB). Used for ID-based matching to contribution specs. */
  ownerPersonId?: number;
  /** Parent category from contribution account config (e.g. "Retirement", "Portfolio"). */
  parentCategory?: string;
  /** "Now" Rule of 55 / separation status; only for 401k/403b-type accounts
   *  (`rothOrderingRules === "pro_rata"`) with a resolvable owner. Future years
   *  are re-evaluated by `projectRuleOf55`, never read from this. */
  ruleOf55?: RuleOf55Status | null;
  /** Companion to `ruleOf55` — Roth contribution/conversion basis "now",
   *  same scope/caveats; seeds tracked Roth basis. */
  rothBasisMeta?: RothBasisMeta | null;
  /** The owner's planned retirement year (birth year + retirement age) — when a still-active
   *  job is assumed to end, for Rule of 55 and the RMD (`projectedSeparationYear`). */
  ownerRetirementYear?: number;
  /** Forces the projected Rule of 55 verdict to ineligible for this owner (the 59½
   *  path still applies; see `projectRuleOf55`'s `opts.forceIneligible`). Only ever
   *  `true`, omitted otherwise so the projection-cache hash stays stable. */
  ruleOf55ForceIneligible?: boolean;
  /** Household accepts the early-withdrawal penalty on this account: its exposed
   *  balance is routable in normal order (not last resort). Only ever `true`, omitted
   *  otherwise (hash stability); read by `computeWithdrawalEligibility`. */
  allowPenalizedWithdrawals?: boolean;
};

/** A part as the engine runs it: its owner's birth comes from the input's
 *  `people` by `ownerPersonId` (absent with no owner). */
export type EnginePart = IndividualAccountInput & { ownerBirth?: Birth };

/** Per-account balance tracked through the engine projection. */
export type IndividualAccountYearBalance = {
  /** The part's identity (`accountIdKeyOf`): joins rows across years and views. */
  accountKey: AccountKey;
  /** As on `IndividualAccountInput`: only when the part has exactly one. */
  performanceAccountId?: number;
  name: string;
  category: AccountCategory;
  taxType: string;
  ownerName?: string;
  /** Owner person ID (from DB). Used for ID-based person filtering. */
  ownerPersonId?: number;
  /** Parent category from contribution account config (e.g. "Retirement", "Portfolio"). */
  parentCategory?: string;
  /** The projection-only retirement brokerage (`origin: "projected"`);
   *  rows appear only once it holds money. */
  projectedOnly?: boolean;
  balance: number;
  /** Cost basis (brokerage-type accounts), tracked per account by the
   *  engine (brokerage-basis.ts): what was paid, so above `balance` after a
   *  loss. */
  costBasis?: number;
  contribution: number;
  employerMatch: number;
  growth: number;
  /** Breakdown of contribution sources (brokerage accounts only). */
  intentionalContribution?: number;
  overflowContribution?: number;
  rampContribution?: number;
  /** The year's draw from this account and the eligibility it ran under:
   *  every retirement year, and a year a paycheck is gone (gap-year-draw.ts).
   *  Absent in an accumulation year with no draw. */
  draw?: AccountYearDraw;
  /** Tracked Roth basis, only for taxFree-bucket accounts with tracked basis;
   *  absent (not zero) otherwise so "no data" never reads as "$0 left". */
  roth?: AccountYearRothBasis;
};

/** One account's draw this year (`IndividualAccountYearBalance.draw`). */
export type AccountYearDraw = {
  /** Per-account withdrawal amount. */
  withdrawal: number;
  /** `AccountEligibility.locked` and `.reason` when routing ran this year: the
   *  full balance treated as locked, and why; absent with no eligibility record. */
  eligibilityLocked?: boolean;
  reason?: EligibilityReason;
  /** Start-of-year dollars drawable this year without the early-withdrawal
   *  penalty, and those that aren't (before this year's withdrawals and
   *  growth — the numbers routing used). */
  penaltyFreeAmount?: number;
  penaltyExposedAmount?: number;
  /** The household lets this account take penalized draws. */
  allowPenalizedWithdrawals?: boolean;
  /** The part of this draw the early-withdrawal penalty is on; absent when
   *  none is (`penalizedDraw`). */
  penalized?: PenalizedDraw;
};

/** A draw's penalized dollars: `amount` is what the penalty is on, and
 *  `conversions` the Roth conversions in their five-year clocks it took,
 *  oldest first. */
export type PenalizedDraw = {
  amount: number;
  conversions: ConversionTaken[];
};

/** The dollars a draw took from one year's conversion. */
export type ConversionTaken = { year: number; taken: number };

/** A Roth part's withdrawal this year: `basis` is the contribution and
 *  conversion basis it took, `growth` the rest, and `taxableGrowth` the part
 *  of `growth` the year's tax counts as income (`splitRothWithdrawalForTax`). */
export type AccountYearRothDrawn = {
  basis: number;
  growth: number;
  taxableGrowth: number;
};

/** One account's tracked Roth basis (`IndividualAccountYearBalance.roth`). */
export type AccountYearRothBasis = {
  /** Tracked Roth basis remaining at END of this year, both phases.
   *  Contribution + conversion basis combined. */
  basisRemaining?: number;
  /** `basisRemaining`'s two parts, as the engine tracked them. */
  contributionBasisRemaining?: number;
  conversionBasisRemaining?: number;
  /** `conversionBasisRemaining` by conversion year, oldest first. */
  conversionLayers?: ConversionLayer[];
  /** THIS year's withdrawal (retirement and gap years), split. */
  drawn?: AccountYearRothDrawn;
  /** True when `basisRemaining` rests on a stale, auto-seeded or below-zero
   *  `account_basis` row (`isBasisUncertain`) — the figure may understate
   *  real basis, never overstate it. */
  basisUncertain?: boolean;
};
