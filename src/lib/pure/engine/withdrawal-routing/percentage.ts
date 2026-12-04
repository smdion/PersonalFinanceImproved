/** Percentage routing: a year's withdrawal split by fixed shares. */
import type { DecumulationSlot } from "../types/routing";
import type { ResolvedDecumulationConfig } from "../types/decumulation";
import type { AccountBalances } from "../../accounts/account-balances.types";
import type { AccountCategory } from "../../../config/account-types";
import { roundToCents } from "../../../utils/math";
import { placeWhole } from "../../accounts/place-whole";
import { splitShares } from "./split-shares";
import {
  getAllCategories,
  getAccountTypeConfig,
} from "../../../config/account-types";
import {
  getTraditionalBalance,
  getRothBalance,
  getTotalBalance,
} from "../../accounts/account-balance";

/**
 * Route withdrawals by percentage split across accounts: each account's
 * share of the need is its split's part of the year's splits (`splitShares`).
 * If an account has insufficient funds, its shortfall redistributes proportionally.
 */
export function routeWithdrawalsPercentage(
  targetWithdrawal: number,
  config: ResolvedDecumulationConfig,
  balances: AccountBalances,
): { slots: DecumulationSlot[]; warnings: string[]; unmetNeed?: number } {
  const warnings: string[] = [];
  const shares = splitShares(config.withdrawalSplits, warnings);

  const available: Record<AccountCategory, number> = Object.fromEntries(
    getAllCategories().map((cat) => [cat, getTotalBalance(balances[cat])]),
  ) as Record<AccountCategory, number>;

  // Placed whole: rounded one by one, the shares can overdraw the target.
  const anyShare = Object.values(shares).some((s) => s > 0);
  const raw = getAllCategories().map((c) => targetWithdrawal * shares[c]);
  const split = anyShare ? placeWhole(targetWithdrawal, raw) : raw;
  const targets: Record<AccountCategory, number> = Object.fromEntries(
    getAllCategories().map((c, i) => [c, split[i]]),
  ) as Record<AccountCategory, number>;

  // Apply account caps and clamp to available balance; with every share 0,
  // the whole need is placed below by room (0%-share accounts' rule).
  let excess = anyShare ? 0 : targetWithdrawal;
  const cappedAccounts = new Set<AccountCategory>();
  for (const cat of getAllCategories()) {
    const accountCap = config.withdrawalAccountCaps[cat];
    // A cap moves the cut-off share to other accounts like an emptied
    // account's does (it was dropped: delivered short with no unmet need).
    if (accountCap !== null && targets[cat] > accountCap) {
      excess += roundToCents(targets[cat] - accountCap);
      targets[cat] = accountCap;
      cappedAccounts.add(cat);
    }
    if (targets[cat] > available[cat]) {
      excess += roundToCents(targets[cat] - available[cat]);
      targets[cat] = available[cat];
      cappedAccounts.add(cat);
    }
  }

  // Redistribute the excess by split until placed (an account taking extra can
  // run dry in turn). 0%-split accounts take what's left once split ones are
  // full; accounts a tax-type cap has stopped take no more.
  const stopped = new Set<AccountCategory>();
  const roomOf = (c: AccountCategory) => {
    if (stopped.has(c)) return 0;
    const cap = config.withdrawalAccountCaps[c];
    const limit = cap !== null ? Math.min(available[c], cap) : available[c];
    return roundToCents(Math.max(0, limit - targets[c]));
  };
  const placeExcess = () => {
    for (
      let pass = 0;
      excess > 0.005 && pass < getAllCategories().length * 2;
      pass++
    ) {
      const withRoom = getAllCategories().filter((c) => roomOf(c) > 0);
      if (withRoom.length === 0) break;
      const splitWeighted = withRoom.filter((c) => shares[c] > 0);
      const pool = splitWeighted.length > 0 ? splitWeighted : withRoom;
      const weightOf = (c: AccountCategory) =>
        splitWeighted.length > 0 ? shares[c] : roomOf(c);
      const totalWeight = pool.reduce((t, c) => t + weightOf(c), 0);
      if (totalWeight <= 0) break;
      const raw = pool.map((c) => excess * (weightOf(c) / totalWeight));
      const parts = placeWhole(excess, raw);
      pool.forEach((c, i) => {
        const extra = Math.min(parts[i]!, roomOf(c));
        targets[c] = roundToCents(targets[c] + extra);
        excess = roundToCents(excess - extra);
      });
    }
  };
  placeExcess();

  // Build slots with tax-type routing within each account. A tax-type cap can
  // cut an account below its target: the cut moves on like any other (it
  // was dropped: delivered short with no unmet need), and the slots rebuild.
  const buildSlots = () => {
    const slots: DecumulationSlot[] = [];
    let totalTradWithdrawn = 0;
    let totalRothWithdrawn = 0;

    for (const category of getAllCategories()) {
      const withdrawal = targets[category];
      let rothWithdrawal = 0;
      let tradWithdrawal = 0;
      let cappedByTaxType = false;

      if (getAccountTypeConfig(category).balanceStructure === "single_bucket") {
        tradWithdrawal = withdrawal;
      } else if (!getAccountTypeConfig(category).supportsRothSplit) {
        // Non-split accounts (e.g. brokerage): neither roth nor traditional
      } else {
        const balance = balances[category];
        const tradBalance = getTraditionalBalance(balance);
        const rothBalance = getRothBalance(balance);
        const taxPref = config.withdrawalTaxPreference[category];
        if (taxPref === "traditional" || taxPref === null) {
          tradWithdrawal = roundToCents(Math.min(withdrawal, tradBalance));
          rothWithdrawal = roundToCents(
            Math.min(withdrawal - tradWithdrawal, rothBalance),
          );
        } else {
          rothWithdrawal = roundToCents(Math.min(withdrawal, rothBalance));
          tradWithdrawal = roundToCents(
            Math.min(withdrawal - rothWithdrawal, tradBalance),
          );
        }

        // Cross-account tax-type caps
        const tradCap = config.withdrawalTaxTypeCaps.traditional;
        if (tradCap !== null && totalTradWithdrawn + tradWithdrawal > tradCap) {
          const allowed = roundToCents(
            Math.max(0, tradCap - totalTradWithdrawn),
          );
          const excessTrad = roundToCents(tradWithdrawal - allowed);
          tradWithdrawal = allowed;
          const extraRoth = roundToCents(
            Math.min(excessTrad, rothBalance - rothWithdrawal),
          );
          rothWithdrawal += extraRoth;
          cappedByTaxType = true;
        }
        const rothCap = config.withdrawalTaxTypeCaps.roth;
        if (rothCap !== null && totalRothWithdrawn + rothWithdrawal > rothCap) {
          const allowed = roundToCents(
            Math.max(0, rothCap - totalRothWithdrawn),
          );
          const excessRoth = roundToCents(rothWithdrawal - allowed);
          rothWithdrawal = allowed;
          const extraTrad = roundToCents(
            Math.min(excessRoth, tradBalance - tradWithdrawal),
          );
          tradWithdrawal += extraTrad;
          cappedByTaxType = true;
        }
      }

      totalTradWithdrawn += tradWithdrawal;
      totalRothWithdrawn += rothWithdrawal;

      const accountCap = config.withdrawalAccountCaps[category];
      slots.push({
        category,
        withdrawal: roundToCents(
          !getAccountTypeConfig(category).supportsRothSplit
            ? withdrawal
            : tradWithdrawal + rothWithdrawal,
        ),
        rothWithdrawal,
        traditionalWithdrawal: tradWithdrawal,
        cappedByAccount: accountCap !== null && withdrawal >= accountCap,
        cappedByTaxType,
        remainingNeed: 0,
      });
    }
    return slots;
  };

  let builtSlots = buildSlots();
  for (let pass = 0; pass < getAllCategories().length * 2; pass++) {
    const cut = builtSlots.filter(
      (s) => targets[s.category] - s.withdrawal > 0.005,
    );
    if (cut.length === 0) break;
    for (const s of cut) {
      excess = roundToCents(excess + targets[s.category] - s.withdrawal);
      targets[s.category] = s.withdrawal;
      stopped.add(s.category);
    }
    placeExcess();
    builtSlots = buildSlots();
  }
  const unmetNeed = excess > 0 ? roundToCents(excess) : undefined;
  return { slots: builtSlots, warnings, unmetNeed };
}
