/** Inputs the projection applies in one calendar year: lump sums, planned
 *  brokerage withdrawals and salary or budget overrides. */

import type {
  AccountCategory,
  ParentCategory,
} from "@/lib/config/account-types";
import type { PortfolioTaxType } from "@/lib/config/enum-values";
import type { RothSplitSide } from "@/lib/config/tax-treatment-buckets";

/**
 * A one-time dollar amount added in a specific year (above $0: lumpSumSchema).
 * NOT sticky-forward — only applied in the exact override year.
 * Bypasses IRS contribution limits (models rollovers, inheritances, etc.).
 */
export type LumpSum = {
  amount: number;
  targetAccount: AccountCategory;
  taxType?: RothSplitSide;
  /** Specific individual account name (e.g., "Long Term Brokerage (Vanguard)").
   *  Matched to its part only when no account id is stored, once per run
   *  (lump-sum-targets.ts); the year logic never reads it. */
  targetAccountName?: string;
  /** Owner of the targeted account, since two members can share an account name.
   *  When set, the name's part of this owner is picked before the others.
   *  Undefined ⇒ name-only match. */
  targetOwnerName?: string;
  /** The named account's performance account and owner (null: joint): the
   *  account, read before the names. A null id (no single account matched)
   *  or an absent one leaves it to the names. */
  targetPerformanceAccountId?: number | null;
  targetOwnerPersonId?: number | null;
  /** Whose money it is: "Portfolio" for the Brokerage page's lump sums,
   *  otherwise retirement money. It lands only in that parent's parts. */
  targetParentCategory?: "Retirement" | "Portfolio";
  label?: string;
};

/**
 * A one-time withdrawal from the Portfolio brokerages in a working year (the
 * Brokerage page's planned events, above $0). It is drawn as a brokerage goal
 * is, before the year's goals.
 */
export type PlannedBrokerageWithdrawal = {
  id: string;
  year: number;
  amount: number;
  label?: string;
};

/**
 * After-tax money a working year pays on top of its spending, once (a purchase's cash). Retirement
 * money pays it: the year draws it, and the tax on that draw (one-time-expenses.ts).
 */
export type OneTimeExpense = {
  year: number;
  amount: number;
  label?: string;
};

/** A year's one-time expenses and their part of its draw: the expense's share of the year's
 *  after-tax need, applied to the withdrawal, its tax and the need left unmet. */
export type OneTimeExpenseDraw = {
  need: number;
  withdrawal: number;
  taxCost: number;
  unmetNeed: number;
};

/** A one-time expense the run doesn't charge: its year is a retirement year, or outside the
 *  projection. */
export type UnchargedOneTimeExpense = OneTimeExpense & {
  reason: "retirementYear" | "outsideProjection";
};

/** One draw from the Portfolio brokerages: the amount drawn (at most what
 *  they hold), the basis and gain it sold, and the gain's tax. */
export type BrokerageDraw = {
  amount: number;
  basisPortion: number;
  gainsPortion: number;
  taxCost: number;
};
/** A goal's draw and a planned withdrawal's, as the year row reports them. */
export type BrokerageGoalDraw = BrokerageDraw & {
  goalId: number;
  name: string;
};
export type PlannedBrokerageDraw = BrokerageDraw & {
  id: string;
  label?: string;
  /** What the withdrawal asked for; `amount` is below it when the
   *  brokerages held less. */
  requested: number;
};

/** Override salary or budget at a specific calendar year in the projection. */
export type RetirementYearOverride = {
  year: number;
  value: number;
  notes?: string;
};

/** A budget change for a year, monthly and in today's dollars: the engine
 *  inflates it to its year. `nominal` marks one already in that year's dollars. */
export type BudgetYearOverride = RetirementYearOverride & { nominal?: true };

/** Why a lump sum picks no single part: its stored account has no part of
 *  its tax type and owner, or its name (with no id) matches none or several. */
export type UnresolvedLumpSumReason =
  "accountGone" | "nameMatchesNone" | "nameMatchesSeveral";

/** A lump sum that picks no single part, so its parent's parts of its
 *  category and tax type share it by balance: the fact a view words
 *  (`resolveLumpSums`), with the name and label it was saved with. */
export type UnresolvedLumpSum = {
  year: number;
  category: AccountCategory;
  taxType: PortfolioTaxType;
  parentCategory: ParentCategory;
  amount: number;
  reason: UnresolvedLumpSumReason;
  targetAccountName?: string;
  label?: string;
};
