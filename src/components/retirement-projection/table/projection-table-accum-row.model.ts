/** The accumulation row's view model: what its cells and tooltips show,
 *  computed from the engine's year with the page's formatters. */
import type { EngineAccumulationYear } from "@/lib/pure/engine/types";
import type { TipColor, TooltipLineItem } from "../types";
import type { ProjectionState } from "../projection-table-types";
import {
  getAllCategories,
  getAccountTypeConfig,
  getDisplayConfig,
  isTaxFreeBucket,
  isOverflowTarget,
} from "@/lib/config/account-types";
import { catDisplayLabel } from "../projection-display";
import { itemTaxType, proRateMonths } from "./projection-columns";
import { safeDivide } from "@/lib/utils/math";
import {
  PERF_CATEGORY_RETIREMENT,
  taxTypeLabel,
} from "@/lib/config/display-labels";
import { annualRaiseLabel } from "@/lib/pure/household/raise-rates";
import { formatCurrency, formatPercent } from "@/lib/utils/format";
import { buildEligibilityNote, ownerAccountLabel } from "./account-notes";
import {
  inTaxBucket,
  moneyInShown,
  shownTotal,
  type ShownPart,
} from "./parts-shown.model";

type AccountBalances = EngineAccumulationYear["individualAccountBalances"];

/** The contribution total's tax-type lines: the own saving the row shows
 *  (moneyInShown) on each side of the Roth-split types, by the bucket a
 *  part books to (inTaxBucket), then each other account type's. */
export function contributionTaxTypeTotals(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
  deflate: ProjectionState["deflate"],
): { label: string; amount: number; color: TipColor }[] {
  type Line = { keep: (part: ShownPart) => boolean; label: string };
  const splitSide = (bucket: string): Line["keep"] => {
    const inBucket = inTaxBucket(bucket);
    return (p) =>
      getAccountTypeConfig(p.category).supportsRothSplit && inBucket(p);
  };
  const lines: (Line & { color: TipColor })[] = [
    { keep: splitSide("preTax"), label: taxTypeLabel("preTax"), color: "blue" },
    {
      keep: splitSide("taxFree"),
      label: taxTypeLabel("taxFree"),
      color: "violet",
    },
    ...getAllCategories()
      .filter((c) => !getAccountTypeConfig(c).supportsRothSplit)
      .map((c): Line & { color: TipColor } => ({
        keep: (p) => p.category === c,
        label: getDisplayConfig(c).displayLabel,
        color: isOverflowTarget(c) ? "amber" : "emerald",
      })),
  ];
  return lines.flatMap(({ keep, label, color }) => {
    const { saving } = moneyInShown(yearRow, personFilter, keep);
    return saving > 0
      ? [{ label, amount: deflate(saving, yearRow.year), color }]
      : [];
  });
}

/** A gap year's draw from the money the row shows (partsShown). */
export function gapDrawnShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
): number {
  return yearRow.gapDraw ? shownTotal(yearRow, personFilter, "withdrawal") : 0;
}

/** Each account drawn from in a gap year, as a retirement year lists them:
 *  owner, tax type, and whether the money is penalty-free. */
export function gapDrawnItems(
  yearRow: EngineAccumulationYear,
  shown: AccountBalances,
  deflate: ProjectionState["deflate"],
): TooltipLineItem[] {
  const items: TooltipLineItem[] = [];
  const categoryOrder = getAllCategories();
  const drawn = shown
    .filter((ia) => (ia.draw?.withdrawal ?? 0) > 0)
    .sort(
      (a, b) =>
        categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category) ||
        (isTaxFreeBucket(a.taxType) ? 1 : 0) -
          (isTaxFreeBucket(b.taxType) ? 1 : 0) ||
        (a.ownerName ?? a.name).localeCompare(b.ownerName ?? b.name),
    );
  for (const ia of drawn)
    items.push({
      label: ownerAccountLabel(ia),
      amount: deflate(ia.draw!.withdrawal, yearRow.year),
      prefix: "-",
      taxType: itemTaxType(ia.category, ia.taxType),
      color: "red",
      group: `Withdrawn · ${catDisplayLabel[ia.category] ?? ia.category}`,
      ...buildEligibilityNote(ia, yearRow, deflate),
    });
  return items;
}

/** Each person's age in this year. */
export function yearAgesTooltip(
  people: { id: number; name: string; birthYear: number }[] | undefined,
  enginePeople: ProjectionState["enginePeople"],
  renderTooltip: ProjectionState["renderTooltip"],
  yearRow: EngineAccumulationYear,
) {
  const pp = people ?? enginePeople;
  if (!pp || pp.length === 0) return undefined;
  return renderTooltip({
    kind: "info",
    lines: pp.map((p) => ({
      text: `${p.name}: ${yearRow.year - p.birthYear}`,
      style: "header" as const,
    })),
  });
}

/** The salary cell's tooltip: the change from last year, the raise and each person's salary. */
export function salaryTooltip(
  result: NonNullable<ProjectionState["result"]>,
  yearRow: EngineAccumulationYear,
  isPersonFiltered: ProjectionState["isPersonFiltered"],
  enginePeople: ProjectionState["enginePeople"],
  personFilter: ProjectionState["personFilter"],
  salaryOverrideNotes: string | null | undefined,
  engineSettings: ProjectionState["engineSettings"],
  enginePerPersonSettings: ProjectionState["enginePerPersonSettings"],
  people: { id: number; name: string; birthYear: number }[] | undefined,
  deflate: ProjectionState["deflate"],
  renderTooltip: ProjectionState["renderTooltip"],
) {
  const previousYear = result.projectionByYear.find(
    (y) => y.year === yearRow.year - 1,
  );
  const personId =
    isPersonFiltered && enginePeople?.find((p) => p.id === personFilter)?.id;
  const currentSalary = salaryShown(yearRow, personFilter);
  // A person with no salary, or one the year doesn't attribute, has none to explain.
  if (currentSalary === undefined || (isPersonFiltered && currentSalary === 0))
    return undefined;
  const prevSalary =
    previousYear && previousYear.phase === "accumulation"
      ? salaryShown(previousYear, personFilter)
      : null;
  const percentChange =
    prevSalary && prevSalary > 0
      ? (currentSalary - prevSalary) / prevSalary
      : null;
  const lines: {
    text: string;
    style: "header" | "meta" | "note";
    color?: TipColor;
  }[] = [];
  if (yearRow.hasSalaryOverride) {
    lines.push({
      text: `Salary changed for this year${salaryOverrideNotes ? ` — ${salaryOverrideNotes}` : ""}`,
      style: "note",
      color: "emerald",
    });
  } else if (percentChange !== null) {
    lines.push({
      text: `${percentChange >= 0 ? "+" : ""}${formatPercent(percentChange, 1)} from prior year`,
      style: "header",
    });
  } else {
    lines.push({
      text: "Base salary (year 1)",
      style: "header",
    });
  }
  if (!yearRow.hasSalaryOverride && engineSettings) {
    const raise = engineSettings.salaryAnnualIncrease;
    lines.push({
      text: `Annual raise: ${annualRaiseLabel(raise == null ? null : Number(raise), enginePerPersonSettings)}/yr`,
      style: "meta",
    });
  }
  if (!personId && yearRow.projectedSalaryByPerson) {
    const pp = people ?? enginePeople;
    const breakdown = (pp ?? [])
      .filter((p) => yearRow.projectedSalaryByPerson?.[p.id])
      .map((p) => ({
        name: p.name,
        salary: yearRow.projectedSalaryByPerson![p.id]!,
      }));
    if (breakdown.length >= 2) {
      lines.push(
        ...breakdown.map((b) => ({
          text: `${b.name}: ${formatCurrency(deflate(b.salary, yearRow.year))}`,
          style: "meta" as const,
        })),
      );
    }
  }
  return renderTooltip({
    kind: "info",
    lines,
  });
}

/** A row's savings rate (savingsRateShown): whether it is the household's,
 *  the rated amount, the salary in full and as rated (pro-rated in a part
 *  year), and the two rates. */
export type SavingsRateShown = {
  ofHousehold: boolean;
  amount: number;
  fullSalary: number;
  salary: number;
  rate: number;
  employeeRate: number;
};

/** The salary a row shows: the household's, or the filtered person's from
 *  projectedSalaryByPerson (none when not in it). Never the household's for
 *  a person: undefined when the year doesn't say whose salary it is. */
export function salaryShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
): number | undefined {
  if (personFilter === "all") return yearRow.projectedSalary;
  const byPerson = yearRow.projectedSalaryByPerson;
  return byPerson ? (byPerson[personFilter] ?? 0) : undefined;
}

/** The salary cell: the salary the row shows, "---" when not known. */
export function displaySalary(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
  deflate: ProjectionState["deflate"],
) {
  const salary = salaryShown(yearRow, personFilter);
  return salary === undefined
    ? "---"
    : formatCurrency(deflate(salary, yearRow.year));
}

/** The savings-rate cell's tooltip: the rate's math, the target and the ceiling. */
export function savingsRateTooltip(
  yearRow: EngineAccumulationYear,
  rate: SavingsRateShown,
  rateIncludesMatch: boolean,
  deflate: ProjectionState["deflate"],
  parentCategoryFilter: string | undefined,
  accumOverrides: ProjectionState["accumOverrides"],
  accumOverrideNotes: string | undefined,
  renderTooltip: ProjectionState["renderTooltip"],
) {
  const {
    amount: rateAmount,
    salary: effectiveSalary,
    rate: effectiveRate,
    employeeRate,
  } = rate;
  const lines: {
    text: string;
    style: "header" | "meta" | "note";
    color?: TipColor;
  }[] = [
    {
      text: `${formatCurrency(deflate(rateAmount, yearRow.year))} / ${formatCurrency(deflate(effectiveSalary, yearRow.year))} = ${formatPercent(effectiveRate, 1)}${rateIncludesMatch ? " (incl. match)" : ""}${parentCategoryFilter ? ` — ${parentCategoryFilter} accounts` : ""}`,
      style: "header",
    },
    {
      text: `Retirement target (retirement accounts, your money): ${formatPercent(yearRow.config.contributionRate, 1)}`,
      style: "meta",
    },
  ];
  if (yearRow.proRateFraction != null) {
    lines.push({
      text: `${proRateMonths(yearRow.proRateFraction)}/12 mo — salary pro-rated from ${formatCurrency(deflate(rate.fullSalary, yearRow.year))}/yr`,
      style: "meta",
    });
  }
  // The ceiling scales retirement contributions only, so the
  // uncapped figure is meaningful on the Retirement view.
  if (
    yearRow.rateCeilingScale != null &&
    yearRow.rateCeilingScale < 1 &&
    yearRow.rateCeilingScale > 0 &&
    parentCategoryFilter === PERF_CATEGORY_RETIREMENT
  ) {
    lines.push({
      text: `Uncapped rate: ${formatPercent(safeDivide(employeeRate, yearRow.rateCeilingScale), 1)} → ${formatPercent(employeeRate, 1)} (ceiling applied)`,
      style: "note",
      color: "amber",
    });
  }
  // Comparable with the retirement target only when it's the same measure:
  // the household's retirement accounts, its own money only.
  if (
    rate.ofHousehold &&
    yearRow.rateCeilingScale == null &&
    parentCategoryFilter === PERF_CATEGORY_RETIREMENT
  ) {
    const diff = employeeRate - yearRow.config.contributionRate;
    if (Math.abs(diff) > 0.001) {
      lines.push({
        text: `Actual ${diff > 0 ? "higher" : "lower"} — per-account specs${diff < 0 ? " / IRS limits" : ""}`,
        style: "note",
        color: "amber",
      });
    }
  }
  if (
    accumOverrides.some(
      (o) => o.year === yearRow.year && o.contributionRate !== undefined,
    )
  ) {
    lines.push({
      text: `Changed for this year${accumOverrideNotes ? ` — ${accumOverrideNotes}` : ""}`,
      style: "note",
      color: "emerald",
    });
  }
  return renderTooltip({
    kind: "info",
    lines,
  });
}
