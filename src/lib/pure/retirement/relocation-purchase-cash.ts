/** A relocation's large purchases' cash in the FI projection: each purchase year's net, as the
 *  analysis card nets it (`purchasePortfolioImpactForYear`), drawn from or added to retirement
 *  money in that working year. */
import { getAllCategories, isOverflowTarget } from "@/lib/config/account-types";
import { largePurchaseLeftOutNote } from "@/lib/config/display-labels/relocation";
import { isWorkingYear } from "@/lib/pure/engine";
import type {
  AccumulationOverride,
  OneTimeExpense,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import {
  precomputePurchases,
  purchasePortfolioImpactForYear,
} from "@/lib/pure/retirement/relocation";
import type { RelocationLargePurchase } from "@/lib/pure/retirement/relocation.types";

type RunYears = Pick<ProjectionInput, "retirementYear" | "projectionEndYear">;

/** Each purchase year from `from` on, its purchases' names and its net cash ($0 years left out). */
function netByYear(
  purchases: readonly RelocationLargePurchase[],
  from: number,
) {
  const purchased = precomputePurchases([...purchases]);
  return [...new Set(purchases.map((p) => p.purchaseYear))]
    .filter((year) => year >= from)
    .sort((a, b) => a - b)
    .map((year) => ({
      year,
      net: purchasePortfolioImpactForYear(year, purchased),
      label: purchases
        .filter((p) => p.purchaseYear === year)
        .map((p) => p.name)
        .join(", "),
    }))
    .filter((y) => y.net !== 0);
}

/** Whether the run charges a year's purchase cash: a working year it projects. */
const charged = (run: RunYears, year: number) =>
  isWorkingYear(run, year) && year <= run.projectionEndYear;

/**
 * A run's purchase cash from a year on. In a working year it projects, a net outlay is a one-time
 * expense, drawn from retirement money with its tax; a net gain (sale proceeds over the outlay) is
 * a lump sum into retirement money, joined to the run's accumulation overrides (`from`).
 */
export function purchaseCash(
  purchases: readonly RelocationLargePurchase[],
  run: RunYears,
) {
  const from = (
    start: number,
    overrides: readonly AccumulationOverride[],
  ): Pick<ProjectionInput, "oneTimeExpenses" | "accumulationOverrides"> => {
    const years = netByYear(purchases, start).filter((y) =>
      charged(run, y.year),
    );
    const oneTimeExpenses: OneTimeExpense[] = years
      .filter((y) => y.net < 0)
      .map(({ year, net, label }) => ({ year, amount: -net, label }));
    const gains: AccumulationOverride[] = years
      .filter((y) => y.net > 0)
      .map(({ year, net, label }) => ({
        year,
        lumpSums: [gainLumpSum(net, label)],
      }));
    return {
      oneTimeExpenses,
      accumulationOverrides: [...overrides, ...gains].sort(
        (a, b) => a.year - b.year,
      ),
    };
  };
  /** A note per purchase year from a year on whose cash the run leaves out: a retirement year,
   *  or a year past the projection. */
  const leftOutNotes = (start: number): string[] =>
    netByYear(purchases, start)
      .filter((y) => !charged(run, y.year))
      .map((y) =>
        largePurchaseLeftOutNote(
          y.label,
          y.year,
          y.net,
          isWorkingYear(run, y.year) ? "outsideProjection" : "retirementYear",
        ),
      );
  return { from, leftOutNotes };
}

/** A net gain as a lump sum into retirement money's overflow-target account. */
function gainLumpSum(amount: number, label: string) {
  return {
    amount,
    targetAccount: getAllCategories().find(isOverflowTarget)!,
    targetParentCategory: "Retirement" as const,
    label,
  };
}

/** Each purchase year's net effect on retirement money, for the projection's rows. */
export function purchaseImpactByYear(
  purchases: ReturnType<typeof precomputePurchases>,
): Map<number, number> {
  return new Map(
    purchases.map((p) => [
      p.purchaseYear,
      purchasePortfolioImpactForYear(p.purchaseYear, purchases),
    ]),
  );
}
