/** The projection table's account columns: a column key's category and Roth/Traditional side, its balance, the accounts it lists, and the contribution-fraction arithmetic. */
import {
  type AccountCategory,
  parseColumnKey,
  ACCOUNT_TYPE_CONFIG,
  isRothType,
  isTaxFree,
  isTaxFreeBucket,
} from "@/lib/config/account-types";
import {
  getTraditionalBalance,
  getRothBalance,
  getTotalBalance,
} from "@/lib/pure/accounts/account-balance";
import { safeDivide } from "@/lib/utils/math";
import { partMoneyIn } from "../own-saving";
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";
import type { AccountSplit, SpecFracInput, MatchFracInput } from "../types";

export function itemTaxType(
  category: string,
  taxField?: string,
): "roth" | "traditional" | undefined {
  const cfg =
    category in ACCOUNT_TYPE_CONFIG
      ? ACCOUNT_TYPE_CONFIG[category as AccountCategory]
      : null;
  if (!cfg || !cfg.supportsRothSplit) return undefined;
  const t = taxField ?? "";
  if (isRothType(t) || isTaxFree(t) || isTaxFreeBucket(t)) return "roth";
  return "traditional";
}

type ColumnTreatment = "traditional" | "roth" | null; // a Roth-split column's side
const isRothColumn = (t: ColumnTreatment) => t === "roth";

const isTraditionalColumn = (t: ColumnTreatment) => t === "traditional";

/** Derive category + tax treatment from a column key like '401k_trad', 'hsa', 'brokerage'. */
export function colKeyParts(key: string): {
  category: string;
  treatment: ColumnTreatment;
} {
  const parsed = parseColumnKey(key);
  if (!parsed) return { category: key, treatment: null };
  const treatment =
    parsed.subKey === "trad"
      ? ("traditional" as const)
      : parsed.subKey === "roth"
        ? ("roth" as const)
        : null;
  return { category: parsed.category, treatment };
}

/** Read a column's balance from balanceByAccount — data-driven, no if-chains. */
export function colBalance(
  ba: import("@/lib/pure/accounts/account-balances.types").AccountBalances,
  key: string,
): number {
  const { category, treatment } = colKeyParts(key);
  const balance = ba[category as AccountCategory];
  if (!balance) return 0;
  if (isRothColumn(treatment)) return getRothBalance(balance);
  if (isTraditionalColumn(treatment)) return getTraditionalBalance(balance);
  return getTotalBalance(balance);
}

export function percentOf(value: number, total: number): number {
  return Math.round(safeDivide(value, total) * 100);
}

export function proRateMonths(fraction: number): number {
  return Math.round(fraction * 12);
}

export function specFrac({
  baseAnnual,
  specTotal,
  specCount,
}: SpecFracInput): number {
  return specTotal > 0 ? baseAnnual / specTotal : safeDivide(1, specCount, 1);
}

export function matchFracOf({
  matchAnnual,
  allMatchAnnual,
}: MatchFracInput): number {
  return safeDivide(matchAnnual, allMatchAnnual);
}

/** The accounts a balance tooltip lists, once each: holding money, or moving over $1 this year. */
export function computeAccountSplits(
  accounts: IndividualAccountYearBalance[],
): AccountSplit[] {
  const seen = new Set<string>();
  const splits: AccountSplit[] = [];
  for (const ia of accounts) {
    if (seen.has(ia.accountKey)) continue;
    seen.add(ia.accountKey);
    const contribution = Math.max(0, partMoneyIn(ia));
    if (ia.balance > 0 || contribution > 1 || Math.abs(ia.growth) > 1) {
      splits.push({
        name: ia.name,
        category: ia.category,
        taxType: ia.taxType,
        balance: ia.balance,
        contribution: contribution,
        growth: ia.growth,
      });
    }
  }
  return splits;
}
