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
  | "warning"
>;

/** Below this share of stop-now trials hitting a penalty-avoided shortfall,
 *  "why stopping today fails" isn't surfaced. Used by both the tooltip line
 *  and the headline caption. */
const COAST_FIRE_GAP_MATERIALITY_THRESHOLD = 0.05;

function hasCoastFireGapAmount(simulation: CoastFireSimulationResult): boolean {
  return (
    simulation.stopNowPenaltyAvoidedShortfallRate >
      COAST_FIRE_GAP_MATERIALITY_THRESHOLD &&
    simulation.stopNowMedianPenaltyAvoidedShortfallPV > 0
  );
}

type DeterministicResult = NonNullable<
  RouterOutputs["projection"]["computeCoastFire"]["result"]
>;

interface CoastFireCardProps {
  input: CoastFireInput;
  /** A Coast FIRE age as its year and whose age it is. */
  ageLabel: (age: number) => string;
  /** Coast FIRE simulation result from use-projection-queries.ts. It runs on
   *  demand (once a Coast FIRE scenario is selected), so the card shows the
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
}

export function CoastFireCard({
  input,
  ageLabel,
  coastFireSimulationResult,
  coastFireSimulationLoading = false,
  coastFireSimulationComputedAt,
  coastFireSimulationNotConfigured,
}: CoastFireCardProps) {
  const { data: deterministic } = trpc.projection.computeCoastFire.useQuery(
    input,
    {
      placeholderData: (prev) => prev,
      staleTime: 60_000,
    },
  );

  const det = deterministic?.result ?? undefined;
  const simulationAvailable = coastFireSimulationResult != null;
  const hasGapAmount =
    simulationAvailable && hasCoastFireGapAmount(coastFireSimulationResult);

  return (
    <KpiCard
      label="Coast FIRE"
      tooltip={[
        "The earliest age at which you can stop contributing and still fund every retirement year of the projection.",
        "Success criterion: every retirement year is funded from retirement money (it doesn't run out or fall short) AND the first year's spending covers your Retirement budget.",
        `Headline combines the Baseline answer (at expected returns) and the Simulated answer (90% confidence across ${DEFAULT_SIMULATION.coastFireTrials.toLocaleString()} random market outcomes) — only shows 'Already ✓' when BOTH agree.`,
        `Baseline is a single expected-return path (same math as the Baseline scenario) — it can't see that real returns vary, so it can't detect a case that only breaks under variance. Simulated (${DEFAULT_SIMULATION.coastFireTrials.toLocaleString()} randomized sequences) is the one actually answering whether this works in practice.`,
        ...(hasGapAmount
          ? [
              `Why stopping today fails: in ${formatPercent(coastFireSimulationResult.stopNowPenaltyAvoidedShortfallRate, 0)} of simulated outcomes, retiring today leaves about ${formatCurrency(coastFireSimulationResult.stopNowMedianPenaltyAvoidedShortfallPV)} (today's $) short in the years before 59½ — money you'd have, but can't reach without a penalty. Building that much more in brokerage or Roth basis by then would close it.`,
            ]
          : []),
      ]}
    >
      {/* Headline upgrades automatically: baseline-only while simulated is
          prefetching, combined baseline+simulated once it lands. Does NOT
          show "Already ✓" unless BOTH baseline and simulated agree. */}
      {simulationAvailable ? (
        <CombinedStatus
          det={det}
          mc={coastFireSimulationResult}
          ageLabel={ageLabel}
        />
      ) : (
        <DeterministicStatus result={det} ageLabel={ageLabel} />
      )}
      <div className="mt-auto pt-2">
        {coastFireSimulationLoading && !coastFireSimulationResult && (
          <div className="text-caption text-muted animate-pulse">
            Running simulations...
          </div>
        )}
        {!simulationAvailable && coastFireSimulationNotConfigured && (
          <div className="text-caption text-faint leading-tight">
            Simulated:{" "}
            {
              SIMULATION_NOT_CONFIGURED_MESSAGE[
                coastFireSimulationNotConfigured
              ]
            }
          </div>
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

/**
 * Combined headline once the simulated result is available: "Already ✓" only when baseline and
 * simulated agree; otherwise the more conservative age, plus any hard "unreachable" verdict.
 */
function CombinedStatus({
  det,
  mc,
  ageLabel,
}: {
  det: DeterministicResult | undefined;
  mc: CoastFireSimulationResult;
  ageLabel: (age: number) => string;
}) {
  if (!det) {
    return <SimulatedOnlyStatus mc={mc} ageLabel={ageLabel} />;
  }

  // Either side saying "unreachable" → plan is not Coast FIRE.
  if (det.status === "unreachable" || mc.status === "unreachable") {
    return (
      <>
        <div className="text-xl font-bold text-red-500 tabular-nums">
          Not reachable
        </div>
        <div className="text-caption text-faint mt-1 leading-tight">
          {det.retired && det.status === "unreachable"
            ? `${RETIRED_PLAN_FAILS}.`
            : mc.status === "unreachable" && det.status !== "unreachable"
              ? "Baseline says reachable but simulated outcomes fail."
              : "Needs contributions through retirement."}
        </div>
      </>
    );
  }

  // Both agree "already Coast FIRE" — the only case where we show the ✓.
  if (det.status === "already_coast" && mc.status === "already_coast") {
    return (
      <>
        <div className="text-xl font-bold text-green-500 tabular-nums">
          Already ✓
        </div>
        <div className="text-caption text-faint mt-1 leading-tight">
          {formatCurrency(det.sustainableWithdrawalToday)}/yr sustainable
        </div>
        <div className="text-caption text-faint leading-tight">
          vs {formatCurrency(det.projectedExpensesAtRetirementToday)} expenses
        </div>
      </>
    );
  }

  // Baseline passes stopping today; simulated doesn't. Baseline is one expected-return path
  // and can't see variance; the simulation answers "does this work in practice." One short
  // line here keeps the hero row height; the full explanation is in the "?" tooltip.
  if (det.status === "already_coast" && mc.status === "found") {
    const hasGapAmount = hasCoastFireGapAmount(mc);
    const shortLine = hasGapAmount
      ? `Stopping today: ~${formatCurrency(mc.stopNowMedianPenaltyAvoidedShortfallPV)} short before 59½ (locked, not broke)`
      : "Stopping today fails on real variance, not baseline's math";
    return (
      <>
        <div className="text-xl font-bold text-yellow-500 tabular-nums">
          {ageLabel(mc.coastFireAge ?? 0)}
        </div>
        <div className="text-caption text-faint mt-1 leading-tight">
          {shortLine}
        </div>
      </>
    );
  }

  // Both "found" — show the more conservative (later) age.
  if (det.status === "found" && mc.status === "found") {
    const detAge = det.coastFireAge ?? 0;
    const simulationAge = mc.coastFireAge ?? 0;
    const headlineAge = Math.max(detAge, simulationAge);
    return (
      <>
        <div className="text-primary text-xl font-bold tabular-nums">
          {ageLabel(headlineAge)}
        </div>
        <div className="text-caption text-faint mt-1 leading-tight">
          {formatCurrency(det.sustainableWithdrawalToday)}/yr sustainable
        </div>
        <div className="text-caption text-faint leading-tight">
          vs {formatCurrency(det.projectedExpensesAtRetirementToday)} expenses
        </div>
      </>
    );
  }

  // det "found" + mc "already_coast" — unusual, MC is easier than
  // deterministic. Show the deterministic age as the conservative answer.
  return (
    <>
      <div className="text-primary text-xl font-bold tabular-nums">
        {ageLabel(det.coastFireAge ?? 0)}
      </div>
      <div className="text-caption text-faint mt-1 leading-tight">
        {formatCurrency(det.sustainableWithdrawalToday)}/yr sustainable
      </div>
      <div className="text-caption text-faint leading-tight">
        vs {formatCurrency(det.projectedExpensesAtRetirementToday)} expenses
      </div>
    </>
  );
}

function SimulatedOnlyStatus({
  mc,
  ageLabel,
}: {
  mc: CoastFireSimulationResult;
  ageLabel: (age: number) => string;
}) {
  if (mc.status === "unreachable") {
    return (
      <div className="text-xl font-bold text-red-500 tabular-nums">
        Not reachable
      </div>
    );
  }
  const label =
    mc.status === "already_coast"
      ? "Already ✓"
      : ageLabel(mc.coastFireAge ?? 0);
  const color =
    mc.status === "already_coast" ? "text-green-500" : "text-primary";
  return (
    <div className={`text-xl font-bold tabular-nums ${color}`}>{label}</div>
  );
}

function DeterministicStatus({
  result,
  ageLabel,
}: {
  result: DeterministicResult | undefined;
  ageLabel: (age: number) => string;
}) {
  if (!result) {
    return <div className="text-faint text-xl font-bold tabular-nums">—</div>;
  }

  if (result.status === "unreachable") {
    return (
      <>
        <div className="text-xl font-bold text-red-500 tabular-nums">
          Not reachable
        </div>
        <div className="text-caption text-faint mt-1 leading-tight">
          {result.retired
            ? `${RETIRED_PLAN_FAILS}.`
            : "Needs contributions through retirement."}
        </div>
      </>
    );
  }

  if (result.status === "already_coast") {
    return (
      <>
        <div className="text-xl font-bold text-green-500 tabular-nums">
          Already ✓
        </div>
        <div className="text-caption text-faint mt-1 leading-tight">
          {formatCurrency(result.sustainableWithdrawalToday)}/yr sustainable
        </div>
        <div className="text-caption text-faint leading-tight">
          vs {formatCurrency(result.projectedExpensesAtRetirementToday)}{" "}
          expenses
        </div>
      </>
    );
  }

  return (
    <>
      <div className="text-primary text-xl font-bold tabular-nums">
        {ageLabel(result.coastFireAge ?? 0)}
      </div>
      <div className="text-caption text-faint mt-1 leading-tight">
        {formatCurrency(result.sustainableWithdrawalToday)}/yr sustainable
      </div>
      <div className="text-caption text-faint leading-tight">
        vs {formatCurrency(result.projectedExpensesAtRetirementToday)} expenses
      </div>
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
    tail = `— not reachable`;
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
          Last run: {formatRelativeTime(computedAt)}
        </div>
      )}
    </div>
  );
}
