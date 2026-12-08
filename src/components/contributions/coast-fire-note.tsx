"use client";

/**
 * What the plan's contributions buy: the age they could stop and retirement
 * still works, from the same Coast FIRE calculation as the Retirement page.
 * Always the plan's active profiles, whichever one this page is showing.
 */
import Link from "next/link";
import { trpc } from "@/lib/trpc";
import { useDashboardProjection } from "@/lib/hooks/use-dashboard-projection";
import { usePlanEngineInput } from "@/lib/hooks/use-plan-engine-input";
import { planAgeLabel } from "@/lib/pure/household/household-timeline";
import { RETIRED_PLAN_FAILS } from "@/lib/config/display-labels";
import { COAST_FIRE_SENTENCES } from "@/lib/config/display-labels/coast-fire-sentences";
import { EngineWarnings } from "@/components/retirement-projection/engine-warnings";
import {
  coastFireHeadline,
  type CoastFireHeadline,
} from "@/lib/pure/retirement/coast-fire-headline";

/** `shownBelow`: notes the page shows itself (the same text), left out here
 *  so each is shown once. */
export function CoastFireNote({ shownBelow = [] }: { shownBelow?: string[] }) {
  const { input, ready } = usePlanEngineInput();
  const { data: projection } = useDashboardProjection();
  const { data } = trpc.projection.computeCoastFire.useQuery(input, {
    enabled: ready,
    staleTime: 60_000,
  });
  // Peek only: the Simulation's last run for this input, if any; never starts one.
  const { data: simulationPeek } =
    trpc.projection.computeCoastFireSimulation.useQuery(
      { ...input, peekOnly: true },
      { enabled: ready, staleTime: 0 },
    );
  const r = data?.result;
  if (!r) return null;
  const first = projection?.result?.projectionByYear[0];
  const stopLabel = (age: number) =>
    first
      ? planAgeLabel(
          first,
          "people" in projection
            ? projection.people.find((p) => p.id === projection.primaryPersonId)
                ?.name
            : undefined,
          age,
        )
      : `age ${age}`;
  const headline = coastFireHeadline(r, simulationPeek?.result ?? undefined);
  return (
    <>
      <p className="text-caption text-muted -mt-2 mb-3">
        {noteText(headline, stopLabel)} —{" "}
        <Link href="/retirement" className="text-blue-600 hover:underline">
          see Coast FIRE on Retirement
        </Link>
        .
      </p>
      {/* The input's setup notes, as the Retirement page shows them. */}
      <EngineWarnings
        warnings={data.notes.filter((n) => !shownBelow.includes(n))}
      />
    </>
  );
}

/** The Retirement card's headline as this note's sentence: marked Baseline's until the
 *  Simulation runs. */
function noteText(
  headline: CoastFireHeadline,
  stopLabel: (age: number) => string,
): string {
  const sentences = COAST_FIRE_SENTENCES;
  const when = (age: number | "already") =>
    age === "already" ? sentences.today : sentences.inYear(stopLabel(age));
  switch (headline.kind) {
    case "baseline":
      return sentences.baseline(when(headline.answer));
    case "already":
      return sentences.both(when("already"));
    case "age":
    case "stopTodayFails":
      return sentences.both(when(headline.age));
    case "notReachable":
      if (headline.why === "retiredPlanFails") return RETIRED_PLAN_FAILS;
      return headline.why === "simulatedFails"
        ? sentences.simulatedFails
        : sentences.needsContributions;
    case "none":
      return "";
  }
}
