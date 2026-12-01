/** The spec-based routing path: a year's specs capped per person (`capSpecs`),
 *  the slot limits and the slots routed from them (`routeFromSpecs`). */
import type { ContributionSpec } from "./types/contribution-spec";
import type { ResolvedAccumulationConfig } from "./types/accumulation";
import type { AccumulationSlot } from "./types/routing";
import type { AccountCategory } from "../../config/account-types";
import { overflowByParent, type OverflowByParent } from "./overflow-by-parent";
import { roundToCents, sumBy } from "../../utils/math";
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
  isPreTaxTreatment,
  isHsaTreatment,
  getLimitGroup,
} from "../../config/account-types";
import {
  capContributionsByLimitGroup,
  type CappedContribution,
} from "../contributions/contribution-caps";
import type {
  CapContext,
  CapRow,
} from "../contributions/contribution-caps.types";
import { OVERFLOW_TOLERANCE } from "../../constants";
import { projectSpecAmount } from "./contribution-projection";
import { remainingRoom } from "./contribution-routing";

/** What the IRS-limit caps run on for one projected year. */
type YearCapInput = {
  /** Limits already grown to the year; taxYear = the year (Dec-31 ages). */
  ctx: Omit<CapContext, "people">;
  people: readonly { id: number; birthYear: number | null }[];
  /** The year's employer money per category — the same dollars the engine
   *  credits; each spec holds its weight of it against the limit (its
   *  `employerShare`, in year 0 by its share of the year: partYearMatchShares). */
  employerMatch: Record<AccountCategory, number>;
  employerWeight?: (spec: ContributionSpec) => number | undefined;
  /** Each person's projected pay for the year (bounds an IRA); null when
   *  the engine doesn't track pay per person. */
  wagesByPerson: ReadonlyMap<number, number> | null;
};

type CappedSpecs = {
  /** Per spec, in spec order. */
  capped: CappedContribution[];
  groupLimits: Map<string, number>;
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
    limitGrowthFactor: number;
    personPay?: {
      projected: ReadonlyMap<number, number>;
      base: Readonly<Record<number, number>>;
    };
  },
  year: YearCapInput,
): CappedSpecs {
  const rows: CapRow[] = specs.map((spec, i) => ({
    id: i,
    personId: spec.personId ?? null,
    accountType: spec.category,
    hsaCoverageType: spec.hsaCoverageType ?? null,
    regularAnnual: roundToCents(projectSpecAmount(spec, amounts)),
    bonusAnnual: 0,
    employerAnnual:
      (year.employerWeight?.(spec) ?? spec.employerShare ?? 0) *
      year.employerMatch[spec.category],
    // Pre-tax and HSA payroll money is left out of W-2 wages.
    reducesCompensation:
      getAccountTypeConfig(spec.category).isPayrollDeductible &&
      (isPreTaxTreatment(spec.taxTreatment) ||
        isHsaTreatment(spec.taxTreatment)),
  }));
  const { byRow, groupLimits } = capContributionsByLimitGroup(rows, {
    ...year.ctx,
    people: year.people.map((p) => ({
      ...p,
      wages: year.wagesByPerson?.get(p.id) ?? null,
    })),
  });
  return { capped: rows.map((r) => byRow.get(r.id)!), groupLimits };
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
 * Routes a year's contributions from per-person IRS-capped specs (capSpecs); over-limit money
 * and money over the household's account caps overflow to brokerage, by parent. Splits use capped amounts.
 */
export function routeFromSpecs(
  specs: readonly ContributionSpec[],
  capped: CappedSpecs,
  yearLimits: Record<AccountCategory, number>,
  employerMatch: Record<AccountCategory, number>,
  config: ResolvedAccumulationConfig,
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
  const overflow = buildCategoryRecord(() => 0);
  const portfolioOver = buildCategoryRecord(() => 0);
  const overNames = buildCategoryRecord(() => new Set<string>());

  specs.forEach((spec, i) => {
    const c = capped.capped[i]!;
    employee[spec.category] += c.cappedAnnual;
    if (isTaxFree(spec.taxTreatment)) roth[spec.category] += c.cappedAnnual;
    if (!isRetirementMoney(spec.parentCategory)) {
      portfolio[spec.category] += c.cappedAnnual;
      if (isTaxFree(spec.taxTreatment))
        portfolioRoth[spec.category] += c.cappedAnnual;
    }
    if (c.overBy > 0) {
      overflow[spec.category] += c.overBy;
      if (!isRetirementMoney(spec.parentCategory))
        portfolioOver[spec.category] += c.overBy;
      overNames[spec.category].add(spec.ownerName ?? "joint");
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
  for (const cat of categoriesWithIrsLimit()) {
    if (overflow[cat] <= 0) continue;
    const amount = spill(overflow[cat], portfolioOver[cat]);
    if (amount < OVERFLOW_TOLERANCE) continue;
    warnings.push(
      `${getAccountTypeConfig(cat).displayLabel.toUpperCase()} contributions over the IRS limit ` +
        `(${[...overNames[cat]].join(", ")}) — $${amount.toLocaleString()} overflow → brokerage`,
    );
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
    overflow[cat] += excess;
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
      overflowAmount: roundToCents(overflow[cat]),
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
