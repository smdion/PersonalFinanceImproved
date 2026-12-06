/** The FI projection's relocation year adjustments, read as the analysis card reads them. */
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { resolveYearAdjustments } from "@/lib/pure/retirement/relocation-spending";
import type { RelocationYearAdjustment } from "@/lib/pure/retirement/relocation.types";
import { budgetSummaries } from "./engine-payload/display";
import type { RetirementData } from "./engine-payload/load";

/** Each adjustment's monthly spending and its notes; one naming a Budget Profile reads it under the scenario's own profiles (`data`'s). */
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
  if (!yearAdjustments.some((a) => a.profileId != null))
    return { adjustments: yearAdjustments, notes: [] };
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
