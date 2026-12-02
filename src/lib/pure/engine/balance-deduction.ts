/**
 * Decumulation's balance steps: the year's excess reinvested on the accounts, depletions tracked,
 * and rounding dust zeroed once the portfolio is depleted.
 */
import type { AccountCategory } from "../../config/account-types";
import type {
  TaxBuckets,
  AccountBalances,
  IndividualAccountInput,
} from "../accounts/account-balances.types";
import type { ProjectionResult } from "./types/projection-result";
import { roundToCents } from "../../utils/math";
import {
  getAllCategories,
  isOverflowTarget,
  isRetirementMoney,
} from "../../config/account-types";
import type { IndKeyFn } from "@/lib/pure/accounts/account-part";
import { inflowShares } from "./individual-accounts/part-weights";
import { placeWhole } from "@/lib/pure/accounts/place-whole";
import { followInflows, type BrokerageBasis } from "./brokerage-basis";
import { surplusCreditFor } from "./draw-cost";

// ---------------------------------------------------------------------------
// The year's excess: what is left past spending and the draw's whole cost
// ---------------------------------------------------------------------------

/** A year's draw against its need: `cost.netCost` is the draw's whole cost
 *  less Social Security's surplus credited against `cost.taxCost`
 *  (`stackedDrawCost`). */
export type YearDrawn = {
  rmdAdded: number;
  totalWithdrawal: number;
  afterTaxNeed: number;
  ssSurplus: number;
  cost: { netCost: number; taxCost: number };
};

/** What a year has left past its need and the draw's whole cost, by source:
 *  `rmd`, the draw past them, at most what the RMD added; `socialSecurity`,
 *  Social Security's surplus past the tax it pays. */
export function yearExcess(drawn: YearDrawn) {
  const { rmdAdded, totalWithdrawal, afterTaxNeed, cost } = drawn;
  const overDraw = totalWithdrawal - afterTaxNeed - cost.netCost;
  const credit = surplusCreditFor(drawn.ssSurplus, cost.taxCost);
  return {
    rmd: roundToCents(Math.min(rmdAdded, Math.max(0, overDraw))),
    socialSecurity: roundToCents(Math.max(0, drawn.ssSurplus - credit)),
  };
}

/** The year's excess with its RMD part reinvested under "reinvest" ("spend"
 *  leaves it spent): `rmdReinvested`. Social Security's part waits for the
 *  year's charges (`reinvestYearSurplus`). */
export function reinvestRmdExcess(
  mode: "reinvest" | "spend",
  drawn: YearDrawn,
  partAccounts: IndividualAccountInput[],
  partBalance: Map<string, number>,
  partKey: IndKeyFn,
  partBasis: BrokerageBasis,
) {
  const excess = yearExcess(drawn);
  const amount = mode === "reinvest" ? excess.rmd : 0;
  const rmdReinvested = reinvestExcess(
    amount,
    partAccounts,
    partBalance,
    partKey,
    partBasis,
  );
  return { ...excess, rmdReinvested };
}

/**
 * `amount` of the year's excess credited to the Retirement-parented overflow accounts as new
 * basis (the RMD's part under "reinvest"; Social Security's once the year's charges are paid);
 * returns what was credited. The settled point after it gives the categories and buckets. */
export function reinvestExcess(
  amount: number,
  partAccounts: IndividualAccountInput[],
  partBalance: Map<string, number>,
  partKey: IndKeyFn,
  partBasis: BrokerageBasis,
): number {
  return followInflows(partAccounts, partKey, partBalance, partBasis, () =>
    creditExcess(roundToCents(amount), partAccounts, partBalance, partKey),
  );
}

/** `excess`, its money credited (not its basis) to the
 *  Retirement-parented overflow accounts in `indBalance`. */
function creditExcess(
  excess: number,
  indAccounts: IndividualAccountInput[],
  indBalance: Map<string, number>,
  indKey: IndKeyFn,
): number {
  if (excess <= 0) return 0;
  const category = getAllCategories().find(isOverflowTarget);
  // The chosen account, else every Retirement brokerage by balance; the
  // opening state always holds one. Never a Portfolio account.
  const retirementAccounts = indAccounts.filter(
    (ia) => ia.category === category && isRetirementMoney(ia.parentCategory),
  );
  const chosen = retirementAccounts.filter((ia) => ia.rmdExcessTarget);
  const target = chosen.length > 0 ? chosen : retirementAccounts;
  const [first] = target;
  if (!first) throw new Error("reinvestExcess: no Retirement brokerage part");
  const balanceOf = (ia: IndividualAccountInput) =>
    Math.max(0, indBalance.get(indKey(ia)) ?? 0);
  // inflowShares decides any group holding money; its fallback, the
  // first part taking it all, is the $0 branch below.
  const targetTotal = target.reduce((s, ia) => s + balanceOf(ia), 0);
  const shares = inflowShares(target.map(balanceOf), () =>
    target.map((_, i) => (i === 0 ? 1 : 0)),
  );
  if (targetTotal > 0) {
    // Each share on the part's own balance, as the $0 branch.
    const raw = shares.map((s) => excess * s);
    placeWhole(excess, raw).forEach((share, i) => {
      const k = indKey(target[i]!);
      indBalance.set(k, roundToCents((indBalance.get(k) ?? 0) + share));
    });
  } else {
    // $0: the fallback above, written on the first part's own
    // balance (a part can sit below $0 until clampIndividualBalances).
    const k = indKey(first);
    indBalance.set(k, roundToCents((indBalance.get(k) ?? 0) + excess));
  }
  return excess;
}

// ---------------------------------------------------------------------------
// Depletion Tracking
// ---------------------------------------------------------------------------

/**
 * Track per-account depletions (first year each sub-bucket hits zero).
 * Mutates `depletionTracked` and `accountDepletions` in place.
 */
export function trackDepletions(
  accountBalance: AccountBalances,
  depletionTracked: Set<string>,
  accountDepletions: ProjectionResult["accountDepletions"],
  year: number,
  age: number,
): void {
  for (const cat of getAllCategories()) {
    const balance = accountBalance[cat];
    const checks: {
      key: string;
      category: AccountCategory;
      subType?: "traditional" | "roth";
      balance: number;
    }[] = [];
    if (balance.structure === "roth_traditional") {
      checks.push({
        key: `${cat}_trad`,
        category: cat,
        subType: "traditional",
        balance: balance.traditional,
      });
      checks.push({
        key: `${cat}_roth`,
        category: cat,
        subType: "roth",
        balance: balance.roth,
      });
    } else if (balance.structure === "single_bucket") {
      checks.push({ key: cat, category: cat, balance: balance.balance });
    } else {
      checks.push({ key: cat, category: cat, balance: balance.balance });
    }
    for (const check of checks) {
      if (check.balance <= 0 && !depletionTracked.has(check.key)) {
        depletionTracked.add(check.key);
        accountDepletions.push({
          category: check.category,
          subType: check.subType,
          depletionYear: year,
          depletionAge: age,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Dust Cleanup
// ---------------------------------------------------------------------------

/**
 * Zero every account part when the total portfolio is effectively depleted
 * (< $1); the settled point after it gives the categories and buckets.
 * Returns true if dust was cleaned.
 */
export function cleanupDust(
  balances: TaxBuckets,
  indAccounts: IndividualAccountInput[],
  indKey: IndKeyFn,
  indBalance: Map<string, number>,
): boolean {
  const rawEndBalance =
    balances.preTax + balances.taxFree + balances.hsa + balances.afterTax;
  if (rawEndBalance >= 1) return false;
  for (const ia of indAccounts) indBalance.set(indKey(ia), 0);
  return true;
}
