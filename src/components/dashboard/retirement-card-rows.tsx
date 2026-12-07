/** The retirement card's rows: baseline withdrawal, Coast FIRE, the last simulation run. */
import { coastFireLabel, coastFireSimulatedNote } from "./coast-fire-label";
import { runningStrategyConfig } from "@/lib/config/stored-withdrawal-strategy";
import { focusHref } from "@/lib/config/focus-topics";
import { FocusLink } from "@/components/ui/focus-link";
import { HelpTip } from "@/components/ui/help-tip";
import { formatCurrency, formatRelativeTime } from "@/lib/utils/format";
import type { RouterOutputs } from "@/lib/trpc";
import type { useDashboardProjection } from "@/lib/hooks/use-dashboard-projection";

/** The baseline withdrawal row, with the active strategy's name. */
export function renderWithdrawalRow(
  settings: Extract<
    NonNullable<ReturnType<typeof useDashboardProjection>["data"]>,
    { settings: unknown }
  >["settings"],
  sustainableWithdrawal: number,
) {
  const strategyKey = settings.withdrawalStrategy as string | undefined;
  const strategyCfg = runningStrategyConfig(strategyKey ?? "");
  const strategyLabel = strategyCfg.label;
  const isDynamic = !strategyCfg.noSpendingRule;
  return (
    <div className="flex justify-between">
      <span className="text-muted">
        Est. Withdrawal (baseline)
        <HelpTip
          text={
            isDynamic
              ? `${strategyLabel} strategy — withdrawal varies year to year. This is your first retirement year's withdrawal in today's dollars: spending less Social Security, plus the tax on the withdrawal.`
              : "Your first retirement year's withdrawal in today's dollars: spending less Social Security, plus the tax on the withdrawal. Does not account for volatility — see Simulation on the Retirement page for a realistic range."
          }
          learnMoreHref="/retirement/decumulation-methodology"
        />
      </span>
      <span className="text-primary">
        {formatCurrency(sustainableWithdrawal)}/yr
        <span className="text-caption text-faint ml-1">
          ({strategyLabel}
          {isDynamic ? ", varies" : ""})
        </span>
      </span>
    </div>
  );
}

/** The Coast FIRE row: the Retirement card's headline, and the Simulation's own answer. */
export function renderCoastFireRow(
  coastFireSimulationPeek:
    RouterOutputs["projection"]["computeCoastFireSimulation"] | undefined,
  ageLabel: (age: number) => string,
  coastFireData: Extract<
    RouterOutputs["projection"]["computeCoastFire"],
    { result: object }
  >,
) {
  const simResult = coastFireSimulationPeek?.result ?? undefined;
  return (
    <div className="flex justify-between">
      <span className="text-muted">
        Coast FIRE
        <HelpTip
          text="The earliest age at which you can stop contributing and still fund every retirement year of the projection. The first retirement year's spending must also cover your Retirement budget. 'Already Coast' means you could stop today. Until the Simulation runs (Retirement page, Projection Health), this is Baseline's answer alone, at expected returns. Once it runs, this is the later of the two answers, as on the Retirement card."
          learnMoreHref={focusHref({ topic: "planHealth" })}
        />
      </span>
      <FocusLink
        focus={{ topic: "planHealth" }}
        className="text-primary hover:underline"
      >
        {coastFireLabel(coastFireData.result, simResult, ageLabel)}
        <span className="text-caption text-faint ml-1">
          {coastFireSimulatedNote(coastFireSimulationPeek, ageLabel)}
        </span>
      </FocusLink>
    </div>
  );
}

/** When the last simulation ran, when one has. */
export function renderLastRunRow(
  simulationPeek:
    RouterOutputs["projection"]["getSimulationSummary"] | undefined,
  coastFireSimulationPeek:
    RouterOutputs["projection"]["computeCoastFireSimulation"] | undefined,
) {
  const lastRunAt = [
    simulationPeek?.computedAt,
    coastFireSimulationPeek?.computedAt,
  ]
    .filter((v): v is string => !!v)
    .sort()
    .at(-1);
  if (!lastRunAt) return null;
  return (
    <div className="flex justify-between">
      <span className="text-muted">Last simulation run</span>
      <span className="text-faint">{formatRelativeTime(lastRunAt)}</span>
    </div>
  );
}
