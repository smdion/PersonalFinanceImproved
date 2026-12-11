/** Performance rollups' pure parts: which category an account row rolls up
 *  into, and a category's sums as annual_performance columns and back. */

import {
  accountTypeToPerformanceCategory,
  type PerfCategory,
} from "@/lib/config/display-labels";
import { type Rollup, computeReturn, rebaseLockedReturn } from "./returns";
import { HALF_CENT } from "@/lib/constants";
import { toNumber, toNumberOrNull } from "@/lib/utils/numbers";
import { RATE_8_6 } from "@/lib/utils/match-rate";

/** annual_performance.category as stored: a performance category or the
 *  "Portfolio" rollup. Text, so any string a row holds. */
export type AnnualCategory = string;

/** parent_category as a row holds it ("Retirement" or "Portfolio" by the
 *  column's check), read as text. */
export type StoredParentCategory = string;

/** The performance_accounts columns these helpers read; a schema row fits
 *  (the account type is what the category lookup takes). */
type PerfAccountRef = {
  id: number;
  accountType: Parameters<typeof accountTypeToPerformanceCategory>[0];
};

/** The annual_performance columns read back as a rollup; a schema row fits. */
type AnnualRollupColumns = {
  beginningBalance: string;
  totalContributions: string;
  yearlyGainLoss: string;
  endingBalance: string;
  employerContributions: string;
  distributions: string;
  fees: string;
  rollovers: string;
};

export function buildPerfAccountLookups<P extends PerfAccountRef>(
  perfAccounts: P[],
) {
  return new Map(perfAccounts.map((pa) => [pa.id, pa]));
}

export function resolveMaster<P extends PerfAccountRef>(
  a: {
    id: number;
    performanceAccountId: number | null;
    institution: string;
    accountLabel: string;
  },
  byId: Map<number, P>,
): P {
  if (a.performanceAccountId == null) {
    throw new Error(
      `account_performance.id=${a.id} (${a.institution}:${a.accountLabel}) has null performanceAccountId`,
    );
  }
  const master = byId.get(a.performanceAccountId);
  if (!master) {
    throw new Error(
      `account_performance.id=${a.id} references missing performance_account.id=${a.performanceAccountId}`,
    );
  }
  return master;
}

/** The rollup category an account row belongs to — from its account type,
 *  never its parentCategory (Retirement is a read-time rollup, not a row). */
export function getEffectiveCategory(
  a: {
    id: number;
    performanceAccountId: number | null;
    institution: string;
    accountLabel: string;
  },
  byId: Map<number, PerfAccountRef>,
): PerfCategory {
  return accountTypeToPerformanceCategory(
    resolveMaster(a, byId).accountType,
  ) as PerfCategory;
}

export const money = (n: number) => n.toFixed(2);

/** annual_return_pct is decimal(8,6): two whole digits, a return under
 *  ±10,000%. A return past it is stored as null (no return stored), which
 *  every reader computes from the row's flows (storedOrComputedReturn). */
export const pct = (n: number | null) => {
  if (n == null) return null;
  const text = n.toFixed(RATE_8_6.places);
  return Math.abs(Number(text)) < 10 ** RATE_8_6.wholeDigits ? text : null;
};

export function rollupColumns(r: Rollup) {
  return {
    beginningBalance: money(r.beginBal),
    totalContributions: money(r.contribs),
    yearlyGainLoss: money(r.gainLoss),
    endingBalance: money(r.endBal),
    employerContributions: money(r.employer),
    distributions: money(r.distributions),
    fees: money(r.fees),
    rollovers: money(r.rollovers),
    annualReturnPct: pct(
      computeReturn(
        r.beginBal,
        r.contribs,
        r.gainLoss,
        r.distributions,
        r.fees,
        r.rollovers,
      ),
    ),
  };
}

type Stored = number | string;

/** A year row's flows and stored return, as stored text or read numbers. */
export type StoredYearReturn = {
  annualReturnPct: Stored | null;
  beginningBalance: Stored;
  totalContributions: Stored;
  yearlyGainLoss: Stored;
  distributions: Stored;
  fees: Stored;
  rollovers: Stored;
};

/** A year row's return: its stored one, else computed from its flows. A
 *  stored return is trusted; null means none was stored (DESIGN § Return %). */
export function storedOrComputedReturn(row: StoredYearReturn): number | null {
  if (row.annualReturnPct !== null) return toNumber(row.annualReturnPct);
  return computeReturn(
    toNumber(row.beginningBalance),
    toNumber(row.totalContributions),
    toNumber(row.yearlyGainLoss),
    toNumber(row.distributions),
    toNumber(row.fees),
    toNumber(row.rollovers),
  );
}

export function rowRollup(row: AnnualRollupColumns): Rollup {
  return {
    beginBal: toNumber(row.beginningBalance),
    contribs: toNumber(row.totalContributions),
    gainLoss: toNumber(row.yearlyGainLoss),
    endBal: toNumber(row.endingBalance),
    employer: toNumber(row.employerContributions),
    distributions: toNumber(row.distributions),
    fees: toNumber(row.fees),
    rollovers: toNumber(row.rollovers),
  };
}

type StoredReturnRow = AnnualRollupColumns & { annualReturnPct: string | null };

/** The figures an edit to a category row's own row sends. */
export type AnnualRowEdit = Partial<StoredReturnRow>;

/** A stored row's return after its figures move by `d`, as the column holds
 *  it: its capital moves only by the edit's (rebaseLockedReturn). */
export function rebasedStoredReturn(row: StoredReturnRow, d: Rollup) {
  const was = rowRollup(row);
  return pct(
    rebaseLockedReturn(
      {
        beginningBalance: was.beginBal,
        totalContributions: was.contribs,
        yearlyGainLoss: was.gainLoss,
        distributions: was.distributions,
        fees: was.fees,
        rollovers: was.rollovers,
        annualReturnPct: toNumberOrNull(row.annualReturnPct),
      },
      d,
    ),
  );
}

/** The flows a year's return reads (computeReturn). */
const RETURN_FLOWS = [
  "beginBal",
  "contribs",
  "gainLoss",
  "distributions",
  "fees",
  "rollovers",
] as const satisfies readonly (keyof Rollup)[];

/**
 * A category row's stored return after an edit to its own figures moves them by `d`.
 * A finalized row keeps its return's basis; an open row's is read from its flows (null).
 */
export function storedReturnAfterEdit(
  row: StoredReturnRow & { isFinalized: boolean },
  d: Rollup,
): string | null {
  if (RETURN_FLOWS.every((f) => Math.abs(d[f]) < HALF_CENT))
    return row.annualReturnPct;
  return row.isFinalized ? rebasedStoredReturn(row, d) : null;
}
