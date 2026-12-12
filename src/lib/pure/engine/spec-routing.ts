/** The spec-based routing path: a year's specs capped per person (`capSpecs`),
 *  the slot limits and the slots routed from them (`routeFromSpecs`). */
import type { ContributionSpec } from "./types/contribution-spec";
import type { ResolvedAccumulationConfig } from "./types/accumulation";
import type { ProjectionInput } from "./types/projection-result";
import type { AccumulationSlot } from "./types/routing";
import type { AccountCategory } from "../../config/account-types";
import { overflowByParent, type OverflowByParent } from "./overflow-by-parent";
import { roundToCents, safeDivide, sumBy } from "../../utils/math";
import {
  getRothFraction,
  getAllCategories,
  getAccountTypeConfig,
  getEffectiveLimit as configGetEffectiveLimit,
  isOverflowTarget,
  categoriesWithIrsLimit,
  buildCategoryRecord,
  isRetirementMoney,
  isRetirementParent,
  isTaxFree,
  getLimitGroup,
} from "../../config/account-types";
import type { CappedSpecs, YearCapInput } from "./spec-caps";
import { capAtRoom } from "./maximize-rows";
import { OVERFLOW_TOLERANCE } from "../../constants";
import { yearIrsLimits } from "../tax/stored-tax-year";
import { asConfigured, projectSpecAmount } from "./contribution-projection";
import { remainingRoom } from "./contribution-routing";

/** A projected year's cap context: its tax year, filing status and its own stored year's IRS
 *  limits (`yearIrsLimits`), grown at the limit growth rate from that year, never backward. */
export const yearCapContext = (
  input: Pick<ProjectionInput, "irsLimitCaps" | "limitGrowthRate">,
  year: number,
): YearCapInput["ctx"] => ({
  taxYear: year,
  filingStatus: input.irsLimitCaps.filingStatus,
  limits: yearIrsLimits(input.irsLimitCaps, year, input.limitGrowthRate).limits,
});

/** What one year's `capSpecs` runs on: the specs' amounts and the year's caps. */
export type YearCapRun = {
  amounts: Parameters<typeof capSpecs>[1];
  year: YearCapInput;
};

/**
 * Cap one year's projected spec amounts per person through the shared
 * contribution-caps module (spec index = row id).
 */
export function capSpecs(
  specs: readonly ContributionSpec[],
  amounts: {
    projectedSalary: number;
    salaryBase: number;
    limitGrowthFactor: Parameters<
      typeof projectSpecAmount
    >[1]["limitGrowthFactor"];
    personPay?: {
      projected: ReadonlyMap<number, number>;
      base: Readonly<Record<number, number>>;
    };
  },
  year: YearCapInput,
): CappedSpecs {
  // As configured (a maximize row at its room): the limits cut it here, and what they cut overflows.
  const money = specs.map((s) => projectSpecAmount(asConfigured(s), amounts));
  return capAtRoom(specs, money, year);
}

/**
 * Each category's slot limit: its group's household limit (shared limits counted once) split by
 * employee money, with leftover room going to the group's own category.
 */
export function slotLimits(
  groupLimits: ReadonlyMap<string, number>,
  employeeByCategory: Partial<Record<AccountCategory, number>>,
): Record<AccountCategory, number> {
  const out = buildCategoryRecord(() => 0);
  const byGroup = new Map<string, AccountCategory[]>();
  for (const cat of categoriesWithIrsLimit()) {
    const group = getLimitGroup(cat)!;
    byGroup.set(group, [...(byGroup.get(group) ?? []), cat]);
  }
  for (const [group, cats] of byGroup) {
    const limit = groupLimits.get(group) ?? 0;
    const leader = cats.find((c) => c === group) ?? cats[0]!;
    const money = (c: AccountCategory) =>
      Math.max(0, employeeByCategory[c] ?? 0);
    const total = sumBy(cats, money);
    for (const c of cats)
      out[c] = roundToCents(
        total >= limit && total > 0
          ? (limit * money(c)) / total
          : c === leader
            ? limit - (total - money(leader))
            : money(c),
      );
  }
  return out;
}

/**
 * Each IRS-limited category's money over its limits (`over`, per spec in spec order), its
 * Portfolio-parented part (still Portfolio money) and the warning naming its owners, for a
 * dollar or more: what every year's overflow to brokerage starts from.
 */
export function overLimitSpills(
  specs: readonly ContributionSpec[],
  over: readonly number[],
) {
  const amount = buildCategoryRecord(() => 0);
  const portfolioPart = buildCategoryRecord(() => 0);
  const names = buildCategoryRecord(() => new Set<string>());
  specs.forEach((spec, i) => {
    if (over[i]! <= 0) return;
    amount[spec.category] += over[i]!;
    if (!isRetirementMoney(spec.parentCategory))
      portfolioPart[spec.category] += over[i]!;
    names[spec.category].add(spec.ownerName ?? "joint");
  });
  return categoriesWithIrsLimit()
    .filter((category) => amount[category] > 0)
    .map((category) => {
      const total = roundToCents(amount[category]);
      return {
        category,
        amount: amount[category],
        portfolioPart: portfolioPart[category],
        warning:
          total < OVERFLOW_TOLERANCE
            ? null
            : `${getAccountTypeConfig(category).displayLabel.toUpperCase()} contributions over the IRS limit ` +
              `(${[...names[category]].join(", ")}) — $${total.toLocaleString()} overflow → brokerage`,
      };
    });
}

/** Year 0 from the paycheck: the specs' money over their limits (`over`, the part's) as the
 *  overflow target's employee money, the overflow by parent, and warnings. */
export function paycheckYearSpill(
  specs: readonly ContributionSpec[],
  over: readonly number[],
) {
  const spills = overLimitSpills(specs, over);
  const total = sumBy(spills, (s) => s.amount);
  return {
    employee: (category: AccountCategory) =>
      isOverflowTarget(category) ? total : 0,
    overflow: overflowByParent((parent) =>
      sumBy(spills, (s) =>
        isRetirementParent(parent)
          ? s.amount - s.portfolioPart
          : s.portfolioPart,
      ),
    ),
    warnings: spills.flatMap((s) => (s.warning ? [s.warning] : [])),
  };
}

/**
 * Routes a year's IRS-capped specs (capSpecs); money over the limits (`over`, the part's of
 * `proRate`, as its full-year rate) and the account caps overflows to brokerage, by parent.
 */
export function routeFromSpecs(
  specs: readonly ContributionSpec[],
  capped: CappedSpecs,
  yearLimits: Record<AccountCategory, number>,
  employerMatch: Record<AccountCategory, number>,
  config: ResolvedAccumulationConfig,
  { over, proRate }: { over: readonly number[]; proRate: number } = {
    over: capped.capped.map((c) => c.overBy),
    proRate: 1,
  },
): {
  slots: AccumulationSlot[];
  warnings: string[];
  overflow: OverflowByParent;
} {
  const warnings: string[] = [];
  const employee = buildCategoryRecord(() => 0);
  const roth = buildCategoryRecord(() => 0);
  const portfolio = buildCategoryRecord(() => 0);
  const portfolioRoth = buildCategoryRecord(() => 0);

  specs.forEach((spec, i) => {
    const c = capped.capped[i]!;
    employee[spec.category] += c.cappedAnnual;
    if (isTaxFree(spec.taxTreatment)) roth[spec.category] += c.cappedAnnual;
    if (!isRetirementMoney(spec.parentCategory)) {
      portfolio[spec.category] += c.cappedAnnual;
      if (isTaxFree(spec.taxTreatment))
        portfolioRoth[spec.category] += c.cappedAnnual;
    }
  });
  // A category's Roth share is fixed before any cut below.
  const rothFrac = Object.fromEntries(
    getAllCategories().map((cat) => [
      cat,
      employee[cat] > 0
        ? roth[cat] / employee[cat]
        : getRothFraction(cat, config.taxSplits),
    ]),
  ) as Record<AccountCategory, number>;
  // Each tax part takes its share of the category's money and fills its
  // Portfolio specs first: what Portfolio keeps in each part.
  const portfolioKept = (category: AccountCategory) => {
    const rothPart = roundToCents(employee[category] * rothFrac[category]);
    const roth = roundToCents(Math.min(portfolioRoth[category], rothPart));
    const traditional = roundToCents(
      Math.min(
        portfolio[category] - portfolioRoth[category],
        roundToCents(employee[category]) - rothPart,
      ),
    );
    return { roth, traditional };
  };

  let retirementOverflow = 0;
  let portfolioOverflow = 0;
  // Portfolio's spill stays Portfolio money in the brokerage slot too.
  const spill = (amount: number, portfolioPart: number) => {
    employee.brokerage += amount;
    portfolio.brokerage += portfolioPart;
    retirementOverflow += amount - portfolioPart;
    portfolioOverflow += portfolioPart;
    return roundToCents(amount);
  };
  // IRS limits, per person (already capped): every cut cent goes to
  // brokerage; only a cut of a dollar or more is worth a warning.
  const fullYear = over.map((amount) => safeDivide(amount, proRate, 0));
  for (const s of overLimitSpills(specs, fullYear)) {
    spill(s.amount, s.portfolioPart);
    if (s.warning) warnings.push(s.warning);
  }
  // The household's own account caps.
  for (const cat of categoriesWithIrsLimit()) {
    const accountCap = config.accountCaps[cat];
    if (accountCap === null || accountCap === undefined) continue;
    const excess = roundToCents(employee[cat] - accountCap);
    if (excess < OVERFLOW_TOLERANCE) continue;
    employee[cat] = accountCap;
    // Portfolio's excess is its money its tax parts don't keep under the cap.
    const kept = portfolioKept(cat);
    const portfolioPart = Math.min(
      excess,
      roundToCents(Math.max(0, portfolio[cat] - kept.roth - kept.traditional)),
    );
    const amount = spill(excess, portfolioPart);
    warnings.push(
      `${getAccountTypeConfig(cat).displayLabel.toUpperCase()} contributions exceed account limit ` +
        `$${accountCap.toLocaleString()} — $${amount.toLocaleString()} overflow → brokerage`,
    );
  }

  const slots: AccumulationSlot[] = [];
  for (const cat of getAllCategories()) {
    const emp = employee[cat];
    const match = employerMatch[cat];
    if (emp <= 0 && match <= 0) continue;
    const irsLimit = yearLimits[cat];
    const accountCap = config.accountCaps[cat];
    const effectiveLimit = isOverflowTarget(cat)
      ? 0
      : configGetEffectiveLimit(cat, irsLimit, accountCap);
    const rothContrib = roundToCents(emp * rothFrac[cat]);
    const kept = portfolioKept(cat);
    slots.push({
      category: cat,
      irsLimit,
      effectiveLimit,
      employerMatch: match,
      employeeContrib: roundToCents(emp),
      rothContrib,
      traditionalContrib: roundToCents(emp - rothContrib),
      remainingSpace: remainingRoom(
        { category: cat, irsLimit, effectiveLimit, employerMatch: match },
        emp,
      ),
      cappedByAccount: accountCap !== null && accountCap < irsLimit,
      cappedByTaxType: false,
      portfolioContrib: roundToCents(kept.roth + kept.traditional),
      portfolioRothContribution: kept.roth,
    });
  }

  return {
    slots,
    warnings,
    overflow: overflowByParent((parent) =>
      isRetirementParent(parent) ? retirementOverflow : portfolioOverflow,
    ),
  };
}
