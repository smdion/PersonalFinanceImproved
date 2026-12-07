/**
 * The Coast FIRE answer as data: the card's headline from Baseline's and the Simulation's
 * answers, and the first Scenario button's from the Simulation's alone. The card words them.
 */
import type { RouterOutputs } from "@/lib/trpc";
import type {
  CoastFireScenarioRun,
  CoastFireUnreachableWhy,
} from "@/lib/config/display-labels/coast-fire-run";

/** The part of computeCoastFire's result the headline reads. */
export type BaselineAnswer = Pick<
  NonNullable<RouterOutputs["projection"]["computeCoastFire"]["result"]>,
  | "status"
  | "coastFireAge"
  | "retired"
  | "sustainableWithdrawalToday"
  | "projectedExpensesAtRetirementToday"
>;

/** The part of computeCoastFireSimulation's result the headline reads. */
export type SimulatedAnswer = Pick<
  NonNullable<
    RouterOutputs["projection"]["computeCoastFireSimulation"]["result"]
  >,
  | "status"
  | "coastFireAge"
  | "retired"
  | "stopNowPenaltyAvoidedShortfallRate"
  | "stopNowMedianPenaltyAvoidedShortfallPV"
>;

/** Baseline's sustainable withdrawal against its expenses, both in today's dollars. */
type Sustainable = { withdrawalToday: number; expensesToday: number };

export type CoastFireHeadline =
  | { kind: "none" }
  | { kind: "notReachable"; why: CoastFireUnreachableWhy | null }
  /** Before the run: Baseline's answer alone, marked as Baseline's. */
  | { kind: "baseline"; answer: number | "already"; sustainable: Sustainable }
  | { kind: "already"; sustainable: Sustainable | null }
  | { kind: "age"; age: number; sustainable: Sustainable | null }
  /** Baseline passes stopping today; the Simulation, which sees variance, doesn't. */
  | { kind: "stopTodayFails"; age: number; shortfallToday: number | null };

/** Below this share of stop-now trials hitting a penalty-avoided shortfall, the card doesn't
 *  say why stopping today fails. */
const STOP_TODAY_GAP_MATERIALITY = 0.05;

/** Why stopping today fails in the Simulation: the share of trials short before 59½ and the
 *  median shortfall in today's dollars; null when not material. */
export function coastFireStopTodayGap(
  simulated: SimulatedAnswer | undefined,
): { rate: number; shortfallToday: number } | null {
  return simulated &&
    simulated.stopNowPenaltyAvoidedShortfallRate > STOP_TODAY_GAP_MATERIALITY &&
    simulated.stopNowMedianPenaltyAvoidedShortfallPV > 0
    ? {
        rate: simulated.stopNowPenaltyAvoidedShortfallRate,
        shortfallToday: simulated.stopNowMedianPenaltyAvoidedShortfallPV,
      }
    : null;
}

function sustainableOf(baseline: BaselineAnswer): Sustainable {
  return {
    withdrawalToday: baseline.sustainableWithdrawalToday,
    expensesToday: baseline.projectedExpensesAtRetirementToday,
  };
}

/** The card's headline. It shows "already" only when every answer it has says so, and
 *  otherwise the more conservative age. */
export function coastFireHeadline(
  baseline: BaselineAnswer | undefined,
  simulated: SimulatedAnswer | undefined,
): CoastFireHeadline {
  if (!simulated) return baselineHeadline(baseline);
  if (!baseline) {
    if (simulated.status === "unreachable")
      return {
        kind: "notReachable",
        why: simulated.retired ? "retiredPlanFails" : null,
      };
    return simulated.status === "already_coast"
      ? { kind: "already", sustainable: null }
      : { kind: "age", age: simulated.coastFireAge ?? 0, sustainable: null };
  }
  if (baseline.status === "unreachable" || simulated.status === "unreachable") {
    const why =
      baseline.retired && baseline.status === "unreachable"
        ? "retiredPlanFails"
        : simulated.status === "unreachable" &&
            baseline.status !== "unreachable"
          ? "simulatedFails"
          : "needsContributions";
    return { kind: "notReachable", why };
  }
  const sustainable = sustainableOf(baseline);
  if (baseline.status === "already_coast")
    return simulated.status === "already_coast"
      ? { kind: "already", sustainable }
      : {
          kind: "stopTodayFails",
          age: simulated.coastFireAge ?? 0,
          shortfallToday:
            coastFireStopTodayGap(simulated)?.shortfallToday ?? null,
        };
  const baselineAge = baseline.coastFireAge ?? 0;
  const age =
    simulated.status === "found"
      ? Math.max(baselineAge, simulated.coastFireAge ?? 0)
      : baselineAge;
  return { kind: "age", age, sustainable };
}

function baselineHeadline(
  baseline: BaselineAnswer | undefined,
): CoastFireHeadline {
  if (!baseline) return { kind: "none" };
  if (baseline.status === "unreachable")
    return {
      kind: "notReachable",
      why: baseline.retired ? "retiredPlanFails" : "needsContributions",
    };
  return {
    kind: "baseline",
    answer:
      baseline.status === "already_coast"
        ? "already"
        : (baseline.coastFireAge ?? 0),
    sustainable: sustainableOf(baseline),
  };
}

/** The Coast FIRE scenario the Simulation's own answer draws; null before the run. The card's
 *  headline also weighs Baseline's answer, so it can differ. */
export function coastFireScenario(
  simulated:
    Pick<SimulatedAnswer, "status" | "coastFireAge"> | null | undefined,
): CoastFireScenarioRun {
  if (simulated?.status === "found") return simulated.coastFireAge;
  if (simulated?.status === "already_coast") return "today";
  return simulated?.status === "unreachable" ? "unreachable" : null;
}
