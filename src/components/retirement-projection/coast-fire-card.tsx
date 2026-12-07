"use client";

/**
 * Coast FIRE hero KPI card: the deterministic age always; once the scenario view or "Validate"
 * runs `computeCoastFireSimulation`, that one result powers this card and the chart's fan bands.
 */

import { DEFAULT_SIMULATION } from "@/lib/constants";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import {
  formatCurrency,
  formatPercent,
  formatRelativeTime,
  formatSuccessPercent,
} from "@/lib/utils/format";
import { RETIRED_PLAN_FAILS } from "@/lib/config/display-labels";
import {
  COAST_FIRE_RUN_LABELS,
  COAST_FIRE_UNREACHABLE_WHY,
} from "@/lib/config/display-labels/coast-fire-run";
import {
  coastFireHeadline,
  coastFireStopTodayGap,
  type CoastFireHeadline,
} from "./coast-fire-answer";
import { CoastFireRunLine } from "./coast-fire-run-line";
import { KpiCard } from "./kpi-card";
import {
  SIMULATION_NOT_CONFIGURED_MESSAGE,
  type SimulationNotConfigured,
} from "@/lib/pure/simulation/not-configured";

type CoastFireInput = Parameters<
  typeof trpc.projection.computeCoastFire.useQuery
>[0];

/** The part of computeCoastFireSimulation's result the card reads. */
type CoastFireSimulationResult = Pick<
  NonNullable<
    RouterOutputs["projection"]["computeCoastFireSimulation"]["result"]
  >,
  | "coastFireAge"
  | "status"
  | "successRate"
  | "stopNowSuccessRate"
  | "stopNowPenaltyAvoidedShortfallRate"
  | "stopNowMedianPenaltyAvoidedShortfallPV"
  | "spendingStabilityRate"
  | "confidenceThreshold"
  | "retired"
  | "warning"
>;

interface CoastFireCardProps {
  input: CoastFireInput;
  /** A Coast FIRE age as its year and whose age it is. */
  ageLabel: (age: number) => string;
  /** Coast FIRE simulation result from use-projection-queries.ts. It runs on
   *  demand (a Coast FIRE scenario or Run), so the card shows the
   *  deterministic age first and upgrades to combined when it arrives. */
  coastFireSimulationResult?: CoastFireSimulationResult;
  /** True while the shared Coast FIRE Simulation query is fetching. */
  coastFireSimulationLoading?: boolean;
  /** When the Coast FIRE Simulation result was computed: an ISO string, or
   *  null when it came from a fresh (uncached) run just now, so the user can
   *  tell a cached result apart from a just-computed one. */
  coastFireSimulationComputedAt?: string | null;
  /** Why the simulated answer can't be computed (no preset, classes or
   *  glide path); the card shows that in place of a simulated figure. */
  coastFireSimulationNotConfigured?: SimulationNotConfigured | null;
  /** Starts the run the Coast FIRE scenarios share; absent where no simulated answer shows. */
  onRunSimulation?: () => void;
}

export function CoastFireCard({
  input,
  ageLabel,
  coastFireSimulationResult,
  coastFireSimulationLoading = false,
  coastFireSimulationComputedAt,
  coastFireSimulationNotConfigured,
  onRunSimulation,
}: CoastFireCardProps) {
  const { data: deterministic } = trpc.projection.computeCoastFire.useQuery(
    input,
    {
      placeholderData: (prev) => prev,
      staleTime: 60_000,
    },
  );

  const simulationAvailable = coastFireSimulationResult != null;
  const stopTodayGap = coastFireStopTodayGap(coastFireSimulationResult);

  return (
    <KpiCard
      label="Coast FIRE"
      tooltip={[
        "The earliest age at which you can stop contributing and still fund every retirement year of the projection.",
        "Success criterion: every retirement year is funded from retirement money (it doesn't run out or fall short) AND the first year's spending covers your Retirement budget.",
        `Headline combines the Baseline answer (at expected returns) and the Simulated answer (90% confidence across ${DEFAULT_SIMULATION.coastFireTrials.toLocaleString()} random market outcomes) — only shows 'Already ✓' when BOTH agree. Before the Simulation runs, the headline is Baseline's alone, marked 'Baseline:'.`,
        `Baseline is a single expected-return path (same math as the Baseline scenario) — it can't see that real returns vary, so it can't detect a case that only breaks under variance. Simulated (${DEFAULT_SIMULATION.coastFireTrials.toLocaleString()} randomized sequences) is the one actually answering whether this works in practice.`,
        ...(stopTodayGap
          ? [
              `Why stopping today fails: in ${formatPercent(stopTodayGap.rate, 0)} of simulated outcomes, retiring today leaves about ${formatCurrency(stopTodayGap.shortfallToday)} (today's $) short in the years before 59½ — money you'd have, but can't reach without a penalty. Building that much more in brokerage or Roth basis by then would close it.`,
            ]
          : []),
      ]}
    >
      <Headline
        headline={coastFireHeadline(
          deterministic?.result ?? undefined,
          coastFireSimulationResult,
        )}
        ageLabel={ageLabel}
      />
      <div className="mt-auto pt-2">
        {coastFireSimulationLoading && !coastFireSimulationResult && (
          <div className="text-caption text-muted animate-pulse">
            Running simulations...
          </div>
        )}
        {!simulationAvailable && coastFireSimulationNotConfigured ? (
          <div className="text-caption text-faint leading-tight">
            Simulated:{" "}
            {
              SIMULATION_NOT_CONFIGURED_MESSAGE[
                coastFireSimulationNotConfigured
              ]
            }
          </div>
        ) : (
          !simulationAvailable &&
          !coastFireSimulationLoading &&
          onRunSimulation && <CoastFireRunLine onRun={onRunSimulation} />
        )}
        {simulationAvailable && (
          <SimulatedDetail
            ageLabel={ageLabel}
            mc={coastFireSimulationResult}
            computedAt={coastFireSimulationComputedAt}
          />
        )}
      </div>
    </KpiCard>
  );
}

/** The headline worded: one big line, then Baseline's sustainable lines or a short reason.
 *  Before the run, Baseline's answer is marked as Baseline's, in a neutral color. */
function Headline({
  headline,
  ageLabel,
}: {
  headline: CoastFireHeadline;
  ageLabel: (age: number) => string;
}) {
  switch (headline.kind) {
    case "none":
      return <div className="text-faint text-xl font-bold tabular-nums">—</div>;
    case "notReachable":
      return (
        <NotReachable
          why={headline.why && COAST_FIRE_UNREACHABLE_WHY[headline.why]}
        />
      );
    case "baseline":
      return (
        <>
          <div className="text-secondary text-xl font-bold tabular-nums">
            {COAST_FIRE_RUN_LABELS.baselineOnly(
              headline.answer === "already"
                ? COAST_FIRE_RUN_LABELS.baselineAlready
                : ageLabel(headline.answer),
            )}
          </div>
          <SustainableLines sustainable={headline.sustainable} />
        </>
      );
    case "already":
    case "age":
      return (
        <>
          <div
            className={`text-xl font-bold tabular-nums ${headline.kind === "already" ? "text-green-500" : "text-primary"}`}
          >
            {headline.kind === "already" ? "Already ✓" : ageLabel(headline.age)}
          </div>
          {headline.sustainable && (
            <SustainableLines sustainable={headline.sustainable} />
          )}
        </>
      );
    case "stopTodayFails":
      // One short line keeps the hero row's height; the "?" tooltip explains.
      return (
        <>
          <div className="text-xl font-bold text-yellow-500 tabular-nums">
            {ageLabel(headline.age)}
          </div>
          <div className="text-caption text-faint mt-1 leading-tight">
            {headline.shortfallToday === null
              ? "Stopping today fails on real variance, not baseline's math"
              : `Stopping today: ~${formatCurrency(headline.shortfallToday)} short before 59½ (locked, not broke)`}
          </div>
        </>
      );
  }
}

/** Baseline's sustainable withdrawal against its expenses, under a headline. */
function SustainableLines({
  sustainable,
}: {
  sustainable: { withdrawalToday: number; expensesToday: number };
}) {
  return (
    <>
      <div className="text-caption text-faint mt-1 leading-tight">
        {formatCurrency(sustainable.withdrawalToday)}/yr sustainable
      </div>
      <div className="text-caption text-faint leading-tight">
        vs {formatCurrency(sustainable.expensesToday)} expenses
      </div>
    </>
  );
}

/** "Not reachable", with why under it when there is a why. */
function NotReachable({ why }: { why: string | null }) {
  return (
    <>
      <div className="text-xl font-bold text-red-500 tabular-nums">
        Not reachable
      </div>
      {why && (
        <div className="text-caption text-faint mt-1 leading-tight">{why}</div>
      )}
    </>
  );
}

/**
 * Simulated detail line, shown whenever the simulated result is available: always "Stopping
 * today: X% simulated", plus the age needed for the confidence threshold if there's a gap.
 */
function SimulatedDetail({
  mc,
  computedAt,
  ageLabel,
}: {
  mc: CoastFireSimulationResult;
  computedAt?: string | null;
  ageLabel: (age: number) => string;
}) {
  const threshold = mc.confidenceThreshold;
  const stopNowPasses = mc.stopNowSuccessRate >= threshold;
  const stopNowColor = stopNowPasses
    ? "text-green-500"
    : mc.stopNowSuccessRate >= 0.7
      ? "text-yellow-500"
      : "text-red-500";

  let tail: string;
  if (mc.status === "unreachable") {
    tail = mc.retired ? `— ${RETIRED_PLAN_FAILS}` : "— not reachable";
  } else if (stopNowPasses) {
    tail = "✓";
  } else if (mc.status === "found" && mc.coastFireAge != null) {
    tail = `— needs ${ageLabel(mc.coastFireAge)} for ${formatPercent(threshold, 0)}`;
  } else {
    tail = "";
  }

  return (
    <div className="text-caption leading-tight">
      <span className="text-faint">Stopping today: </span>
      <span className={`font-semibold ${stopNowColor}`}>
        {formatSuccessPercent(mc.stopNowSuccessRate)} simulated
      </span>
      <span className="text-faint ml-1">{tail}</span>
      {/* The full "why" (with the dollar figure) lives in KpiCard's "?"
          tooltip, keeping this card's height in line with its hero-row siblings. */}
      {mc.warning && (
        <div className="mt-0.5 text-yellow-500">⚠ non-monotone</div>
      )}
      {computedAt && (
        <div className="text-faint mt-0.5">
          {COAST_FIRE_RUN_LABELS.lastRun(formatRelativeTime(computedAt))}
        </div>
      )}
    </div>
  );
}
