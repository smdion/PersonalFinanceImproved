"use client";

/**
 * The household's ranked recommendations, less dismissed or snoozed ones. The
 * Recommendations page and the dashboard Checkup both read this so counts agree.
 */
import { useContributionSummaryInput } from "@/lib/hooks/use-contribution-summary-input";
import { useMilestones } from "@/lib/hooks/use-milestones";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { recommendationsFromCaps } from "@/lib/pure/advice/recommendations-caps";
import { useRecommendationDismissals } from "@/lib/hooks/use-recommendation-dismissals";
import { applyDismissals } from "@/lib/pure/advice/recommendation-dismissals";
import { useDataSourceStatuses } from "@/lib/hooks/use-data-source-statuses";
import {
  recommendationsFromDataSources,
  recommendationsFromFilingStatus,
} from "@/lib/pure/advice/recommendations-data";
import { useHouseholdIncomeSummary } from "@/lib/hooks/use-household-income-summary";
import { budgetApiServiceLabel } from "@/lib/config/display-labels";
import { useRothIra } from "@/lib/hooks/use-roth-ira";
import { recommendationsFromRothIra } from "@/lib/pure/advice/recommendations-roth";
import { useInvestingFindings } from "@/lib/hooks/use-investing-findings";
import { recommendationsFromCash } from "@/lib/pure/advice/recommendations-cash";
import { classesUnderTarget } from "@/lib/pure/advice/milestones/investing";
import { recommendationsFromFunds } from "@/lib/pure/advice/recommendations-funds";
import {
  rankRecommendations,
  recommendationsFromMilestones,
  type Recommendation,
} from "@/lib/pure/advice/recommendations";

export function useRecommendations(): ReturnType<typeof useMilestones> & {
  recommendations: Recommendation[];
  dismissed: Recommendation[];
} {
  const milestones = useMilestones();
  const { dismissals, today } = useRecommendationDismissals();
  const data = useDataSourceStatuses();
  const income = useHouseholdIncomeSummary();
  const roth = useRothIra(income);
  const cash = useInvestingFindings();
  const contribs = trpc.contribution.computeSummary.useQuery(
    useContributionSummaryInput(),
  );
  const ranked = rankRecommendations([
    ...capRecommendations(contribs.data, today),
    // A fund the cheaper-equivalent item already names (with its saving)
    // isn't repeated by the fund-costs milestone.
    ...recommendationsFromMilestones(
      milestones.results,
      new Set(cash.cheaper.map((f) => f.fund)),
    ),
    ...recommendationsFromDataSources(data.statuses, (s) =>
      s.source.key === "budgetApi"
        ? budgetApiServiceLabel(data.syncStatus?.service)
        : s.source.label,
    ),
    ...recommendationsFromFilingStatus(income.data?.filingStatus),
    ...recommendationsFromRothIra(
      roth.view,
      roth.taxYear ?? Number(today.slice(0, 4)),
      today,
    ),
    ...recommendationsFromCash({
      ...cash,
      underTarget: classesUnderTarget(milestones.input?.holdings ?? null),
      investedAssets: investedNow(milestones.input?.years),
    }),
    ...recommendationsFromFunds(cash),
  ]);
  const { shown, dismissed } = applyDismissals(ranked, dismissals, today);
  return {
    ...milestones,
    // Wait for the data-source checks too, or "Nothing to do" flashes
    // before the "Keep data current" items arrive.
    isLoading:
      milestones.isLoading ||
      !data.loaded ||
      roth.isLoading ||
      cash.isLoading ||
      contribs.isLoading,
    recommendations: shown,
    dismissed,
  };
}

/**
 * The top Paycheck to-do, without the rest of the set. Only the IRS caps and
 * the milestones write Paycheck items, and each ranks and dismisses alone.
 */
export function useTopPaycheckAction(): string | null {
  const { results } = useMilestones();
  const { dismissals, today } = useRecommendationDismissals();
  const contribs = trpc.contribution.computeSummary.useQuery(
    useContributionSummaryInput(),
  );
  const ranked = rankRecommendations([
    ...capRecommendations(contribs.data, today),
    ...recommendationsFromMilestones(results),
  ]);
  const { shown } = applyDismissals(ranked, dismissals, today);
  return shown.find((r) => r.area === "paycheck")?.action ?? null;
}

/** The IRS-limit items from the contribution summary, per person and joint. */
function capRecommendations(
  data: RouterOutputs["contribution"]["computeSummary"] | undefined,
  today: string,
): Recommendation[] {
  return recommendationsFromCaps(
    [
      ...(data?.people ?? []).map((p) => ({
        personId: p.person.id,
        personName: p.person.name,
        accountTypes: p.accountTypes,
      })),
      {
        personId: null,
        personName: null,
        accountTypes: data?.jointAccountTypes ?? [],
      },
    ],
    Number(today.slice(0, 4)),
  );
}

/** The household's invested money now: the current year's liquid
 *  investments less its cash. */
function investedNow(
  years:
    readonly { isCurrent: boolean; liquid: number; cash: number }[] | undefined,
): number | undefined {
  const now = years?.find((y) => y.isCurrent);
  return now ? now.liquid - now.cash : undefined;
}
