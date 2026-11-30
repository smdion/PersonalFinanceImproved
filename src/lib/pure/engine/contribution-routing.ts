/**
 * Accumulation-phase routing: waterfall (priority order) or percentage split; the per-account
 * specs route in spec-routing.ts. All take ResolvedAccumulationConfig, never raw overrides.
 */
import type { ResolvedAccumulationConfig } from "./types/accumulation";
import type { AccumulationSlot, TaxSplitConfig } from "./types/routing";
import type { AccountCategory } from "../../config/account-types";
import { roundToCents } from "../../utils/math";
import {
  getRothFraction as configGetRothFraction,
  getAllCategories,
  getAccountTypeConfig,
  getEffectiveLimit as configGetEffectiveLimit,
  isOverflowTarget,
} from "../../config/account-types";
import { OVERFLOW_TOLERANCE } from "../../constants";

/**
 * Get the Roth fraction for an account category.
 * Delegates to config-driven helper — no hardcoded category checks.
 */
function getRothFraction(
  category: AccountCategory,
  taxSplits: TaxSplitConfig,
): number {
  return configGetRothFraction(category, taxSplits);
}

/**
 * The employee money that fits under a category's effective limit: employer
 * money that counts toward the IRS limit (HSA) comes off the IRS limit
 * first; an account cap bounds employee money only.
 */
function employeeRoom(
  category: AccountCategory,
  irsLimit: number,
  effectiveLimit: number,
  employerMatch: Record<AccountCategory, number>,
): number {
  const counted = getAccountTypeConfig(category).matchCountsTowardLimit
    ? (employerMatch[category] ?? 0)
    : 0;
  return Math.max(0, Math.min(effectiveLimit, irsLimit - counted));
}

/** A slot's room left for employee money (employer money that counts
 *  already taken off); 0 for the overflow target. */
export function remainingRoom(
  slot: Pick<
    AccumulationSlot,
    "category" | "irsLimit" | "effectiveLimit" | "employerMatch"
  >,
  employee: number,
): number {
  if (isOverflowTarget(slot.category)) return 0;
  return roundToCents(
    Math.max(
      0,
      employeeRoom(slot.category, slot.irsLimit, slot.effectiveLimit, {
        [slot.category]: slot.employerMatch,
      } as Record<AccountCategory, number>) - employee,
    ),
  );
}

/**
 * Route contributions through accounts for one year using waterfall mode.
 * Fills accounts in priority order up to effective limits.
 */
export function routeWaterfall(
  targetContribution: number,
  config: ResolvedAccumulationConfig,
  yearLimits: Record<AccountCategory, number>,
  employerMatch: Record<AccountCategory, number>,
): { slots: AccumulationSlot[]; warnings: string[] } {
  const warnings: string[] = [];

  if (!config.accountOrder || config.accountOrder.length === 0) {
    warnings.push(
      "No account order configured — contributions cannot be routed. " +
        "Configure account priority in contribution settings.",
    );
    return { slots: [], warnings };
  }

  let remaining = targetContribution;
  const slots: AccumulationSlot[] = [];

  // Track running totals for tax-type caps
  let totalRothUsed = 0;
  let totalTradUsed = 0;

  for (const category of config.accountOrder) {
    const irsLimit = yearLimits[category];
    const accountCap = config.accountCaps[category];
    const effectiveLimit = configGetEffectiveLimit(
      category,
      irsLimit,
      accountCap,
    );

    const room = employeeRoom(
      category,
      irsLimit,
      effectiveLimit,
      employerMatch,
    );

    let employeeContrib: number;
    if (isOverflowTarget(category)) {
      employeeContrib = roundToCents(remaining);
      remaining = 0;
    } else {
      employeeContrib = roundToCents(Math.min(remaining, room));
      remaining = roundToCents(remaining - employeeContrib);
    }

    // Apply tax split within account
    const rothFrac = getRothFraction(category, config.taxSplits);
    let rothContrib = roundToCents(employeeContrib * rothFrac);
    let tradContrib = roundToCents(employeeContrib - rothContrib);

    // Check cross-account tax-type caps
    let cappedByTaxType = false;
    const rothCap = config.taxTypeCaps.roth;
    if (rothCap !== null && totalRothUsed + rothContrib > rothCap) {
      const allowed = roundToCents(Math.max(0, rothCap - totalRothUsed));
      const excess = roundToCents(rothContrib - allowed);
      rothContrib = allowed;
      // Excess Roth shifts to Traditional within same account
      tradContrib = roundToCents(tradContrib + excess);
      cappedByTaxType = true;
      warnings.push(
        `Roth cap ($${rothCap.toLocaleString()}) hit — ` +
          `$${excess.toLocaleString()} shifted to Traditional in ${category}`,
      );
    }
    const tradCap = config.taxTypeCaps.traditional;
    if (tradCap !== null && totalTradUsed + tradContrib > tradCap) {
      const allowed = roundToCents(Math.max(0, tradCap - totalTradUsed));
      const excess = roundToCents(tradContrib - allowed);
      tradContrib = allowed;
      // Excess Traditional shifts to Roth within same account
      rothContrib = roundToCents(rothContrib + excess);
      cappedByTaxType = true;
      warnings.push(
        `Traditional cap ($${tradCap.toLocaleString()}) hit — ` +
          `$${excess.toLocaleString()} shifted to Roth in ${category}`,
      );
    }

    // Recalculate total after tax-type cap adjustments
    employeeContrib = roundToCents(rothContrib + tradContrib);

    totalRothUsed += rothContrib;
    totalTradUsed += tradContrib;

    const cappedByAccount = accountCap !== null && accountCap < irsLimit;
    const overflowAmount = isOverflowTarget(category)
      ? 0
      : roundToCents(Math.max(0, targetContribution - room - remaining));

    slots.push({
      category,
      irsLimit,
      effectiveLimit: isOverflowTarget(category) ? 0 : effectiveLimit,
      employerMatch: employerMatch[category],
      employeeContrib,
      rothContrib,
      traditionalContrib: tradContrib,
      remainingSpace: isOverflowTarget(category)
        ? 0
        : roundToCents(room - employeeContrib),
      cappedByAccount,
      cappedByTaxType,
      overflowAmount,
    });

    if (cappedByAccount) {
      warnings.push(
        `${category} capped at $${accountCap!.toLocaleString()} ` +
          `(IRS limit: $${irsLimit.toLocaleString()})`,
      );
    }
  }

  // Ensure brokerage catches remaining if not in order
  const hasBrokerage = slots.some((s) => isOverflowTarget(s.category));
  if (!hasBrokerage && remaining > 0) {
    slots.push({
      category: "brokerage",
      irsLimit: 0,
      effectiveLimit: 0,
      employerMatch: employerMatch.brokerage,
      employeeContrib: roundToCents(remaining),
      rothContrib: 0,
      traditionalContrib: 0,
      remainingSpace: 0,
      cappedByAccount: false,
      cappedByTaxType: false,
      overflowAmount: 0,
    });
    remaining = 0;
  }

  return { slots, warnings };
}

/**
 * Route contributions through accounts for one year using percentage mode.
 * Splits by configured percentages, then redistributes excess from capped accounts.
 */
export function routePercentage(
  targetContribution: number,
  config: ResolvedAccumulationConfig,
  yearLimits: Record<AccountCategory, number>,
  employerMatch: Record<AccountCategory, number>,
): { slots: AccumulationSlot[]; warnings: string[] } {
  const warnings: string[] = [];

  // Track running totals for tax-type caps
  let totalRothUsed = 0;
  let totalTradUsed = 0;

  // First pass: allocate by percentage, clamped to effective limits
  const allocations: {
    category: AccountCategory;
    requested: number;
    allocated: number;
    overflow: number;
    percent: number;
  }[] = [];
  let totalOverflow = 0;

  for (const category of getAllCategories()) {
    const percent = config.accountSplits[category] ?? 0;
    const requested = roundToCents(targetContribution * percent);
    const irsLimit = yearLimits[category];
    const accountCap = config.accountCaps[category];
    const effectiveLimit = configGetEffectiveLimit(
      category,
      irsLimit,
      accountCap,
    );

    const allocated = isOverflowTarget(category)
      ? requested
      : Math.min(
          requested,
          employeeRoom(category, irsLimit, effectiveLimit, employerMatch),
        );
    const overflow = roundToCents(requested - allocated);
    totalOverflow += overflow;

    allocations.push({
      category,
      requested,
      allocated: roundToCents(allocated),
      overflow,
      percent,
    });

    if (overflow >= OVERFLOW_TOLERANCE && !isOverflowTarget(category)) {
      const capLabel =
        accountCap !== null && accountCap < irsLimit
          ? `account cap $${accountCap.toLocaleString()}`
          : `IRS limit $${irsLimit.toLocaleString()}`;
      warnings.push(
        `${category}: $${overflow.toLocaleString()} overflow (${capLabel} exceeded)`,
      );
    }
  }

  // Second pass: redistribute overflow proportionally to accounts with remaining space
  if (totalOverflow > 0) {
    let redistributed = 0;
    const uncapped = allocations.filter((a) => {
      if (isOverflowTarget(a.category)) return true;
      const irsLimit = yearLimits[a.category];
      const accountCap = config.accountCaps[a.category];
      const effectiveLimit = configGetEffectiveLimit(
        a.category,
        irsLimit,
        accountCap,
      );
      return (
        a.allocated <
        employeeRoom(a.category, irsLimit, effectiveLimit, employerMatch)
      );
    });

    const uncappedTotalPercent = uncapped.reduce((s, a) => s + a.percent, 0);

    for (const a of uncapped) {
      const share =
        uncappedTotalPercent > 0
          ? roundToCents(totalOverflow * (a.percent / uncappedTotalPercent))
          : roundToCents(totalOverflow / uncapped.length);

      if (isOverflowTarget(a.category)) {
        a.allocated = roundToCents(a.allocated + share);
        redistributed += share;
      } else {
        const irsLimit = yearLimits[a.category];
        const accountCap = config.accountCaps[a.category];
        const effectiveLimit = configGetEffectiveLimit(
          a.category,
          irsLimit,
          accountCap,
        );
        const canAbsorb = roundToCents(
          employeeRoom(a.category, irsLimit, effectiveLimit, employerMatch) -
            a.allocated,
        );
        const absorbed = Math.min(share, canAbsorb);
        a.allocated = roundToCents(a.allocated + absorbed);
        redistributed += absorbed;
      }
    }

    // Any remaining goes to brokerage
    const stillRemaining = roundToCents(totalOverflow - redistributed);
    if (stillRemaining > 0) {
      const brokerageAllocation = allocations.find((a) =>
        isOverflowTarget(a.category),
      );
      if (brokerageAllocation) {
        brokerageAllocation.allocated = roundToCents(
          brokerageAllocation.allocated + stillRemaining,
        );
      } else {
        allocations.push({
          category: "brokerage",
          requested: 0,
          allocated: stillRemaining,
          overflow: 0,
          percent: 0,
        });
      }
    }
  }

  // Build slots with tax split
  const slots: AccumulationSlot[] = allocations.map((a) => {
    const irsLimit = yearLimits[a.category];
    const accountCap = config.accountCaps[a.category];
    const effectiveLimit = isOverflowTarget(a.category)
      ? 0
      : configGetEffectiveLimit(a.category, irsLimit, accountCap);

    const rothFrac = getRothFraction(a.category, config.taxSplits);
    let rothContrib = roundToCents(a.allocated * rothFrac);
    let tradContrib = roundToCents(a.allocated - rothContrib);

    // Check cross-account tax-type caps
    let cappedByTaxType = false;
    const rothCap = config.taxTypeCaps.roth;
    if (rothCap !== null && totalRothUsed + rothContrib > rothCap) {
      const allowed = roundToCents(Math.max(0, rothCap - totalRothUsed));
      const excess = roundToCents(rothContrib - allowed);
      rothContrib = allowed;
      tradContrib = roundToCents(tradContrib + excess);
      cappedByTaxType = true;
    }
    const tradCap = config.taxTypeCaps.traditional;
    if (tradCap !== null && totalTradUsed + tradContrib > tradCap) {
      const allowed = roundToCents(Math.max(0, tradCap - totalTradUsed));
      const excess = roundToCents(tradContrib - allowed);
      tradContrib = allowed;
      rothContrib = roundToCents(rothContrib + excess);
      cappedByTaxType = true;
    }

    totalRothUsed += rothContrib;
    totalTradUsed += tradContrib;

    return {
      category: a.category,
      irsLimit,
      effectiveLimit,
      employerMatch: employerMatch[a.category],
      employeeContrib: roundToCents(rothContrib + tradContrib),
      rothContrib,
      traditionalContrib: tradContrib,
      remainingSpace: remainingRoom(
        {
          category: a.category,
          irsLimit,
          effectiveLimit,
          employerMatch: employerMatch[a.category],
        },
        a.allocated,
      ),
      cappedByAccount: accountCap !== null && accountCap < irsLimit,
      cappedByTaxType,
      overflowAmount: a.overflow,
    };
  });

  return { slots, warnings };
}
