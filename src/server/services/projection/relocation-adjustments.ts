/** The FI projection's relocation year adjustments, typed amounts and large purchases, read as the analysis card reads them. */
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import {
  readScenarioAmounts,
  resolveYearAdjustments,
} from "@/lib/pure/retirement/relocation-spending";
import type { RelocationYearAdjustment } from "@/lib/pure/retirement/relocation.types";
import { yearAdjustmentBudget } from "@/lib/pure/retirement/year-adjustment-budget";
import { budgetSummaries } from "./engine-payload/display";
import type { RetirementData } from "./engine-payload/load";

/** Each adjustment's monthly spending and its reasons; one naming a Budget Profile reads it under the scenario's own profiles (`data`'s). */
export async function scenarioYearAdjustments(
  ctx: { db: Db; scope: RequestScope },
  data: RetirementData,
  {
    salaryProfileId,
    yearAdjustments,
  }: {
    salaryProfileId: number | null;
    yearAdjustments: readonly RelocationYearAdjustment[];
  },
) {
  // With no Budget Profile named, no totals are read; typed amounts still pass the resolver.
  if (!yearAdjustments.some((a) => yearAdjustmentBudget(a) !== null))
    return resolveYearAdjustments(yearAdjustments, []);
  const { budgetProfileSummaries } = await budgetSummaries(
    data.allBudgetProfiles,
    data.allBudgetItems,
    ctx.db,
    {
      asOf: ctx.scope.asOf,
      contributionProfileId: data.contributionProfileRow?.id,
      salaryProfileId: salaryProfileId ?? undefined,
    },
  );
  return resolveYearAdjustments(yearAdjustments, budgetProfileSummaries);
}

/** readScenarioAmounts with each typed amount as a year's (undefined: none, it spends its Budget Profile). */
export function annualScenarioAmounts(
  scenario: Parameters<typeof readScenarioAmounts>[0],
) {
  const read = readScenarioAmounts(scenario);
  const annual = (monthly: number | null) =>
    monthly === null ? undefined : monthly * 12;
  return {
    ...read,
    current: annual(read.current),
    relocation: annual(read.relocation),
  };
}
