import { SIMULATION_NOT_CONFIGURED_MESSAGE } from "@/lib/pure/simulation/not-configured";
import { MEANINGFUL_CHANGE } from "@/lib/pure/retirement/strategy-levers";
import type { RouterOutputs } from "@/lib/trpc";
import { formatSuccessPercent } from "@/lib/utils/format";

type StrategyAnalyzerProps = {
  analyzerEnabled: boolean;
  setAnalyzerEnabled: (enabled: boolean) => void;
  analyzerQuery: {
    data: RouterOutputs["projection"]["computeStrategyAnalysis"] | undefined;
    isLoading: boolean;
    isError: boolean;
  };
};
/** The opt-in strategy analyzer: its button, its states and the levers it ranks. */
export function StrategyAnalyzer({
  analyzerEnabled,
  setAnalyzerEnabled,
  analyzerQuery,
}: StrategyAnalyzerProps) {
  const { data } = analyzerQuery;
  return (
    <div className="mt-4 border-t pt-3">
      {!analyzerEnabled ? (
        <div className="flex justify-end">
          <button
            onClick={() => setAnalyzerEnabled(true)}
            className="text-label rounded border border-sky-400/30 px-2 py-0.5 text-sky-400 transition-colors hover:border-sky-400/60 hover:text-sky-300"
          >
            Analyze My Strategy →
          </button>
        </div>
      ) : analyzerQuery.isLoading ? (
        <div className="text-faint animate-pulse py-3 text-center text-xs">
          Running scenario analysis...
        </div>
      ) : data && !data.baseline ? (
        <div className="text-faint rounded-lg border border-amber-500/20 bg-amber-950/20 p-3 text-xs">
          {"notConfigured" in data
            ? SIMULATION_NOT_CONFIGURED_MESSAGE[data.notConfigured]
            : "Add a person and configure retirement settings to analyze your strategy."}
        </div>
      ) : analyzerQuery.data?.baseline &&
        analyzerQuery.data.recommendations.length > 0 ? (
        <div className="rounded-lg border border-sky-500/20 bg-sky-950/20 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h4 className="text-primary text-sm font-semibold">
                Strategy Analysis — {analyzerQuery.data.strategyLabel}
              </h4>
              <p className="text-label text-faint">
                Current settings:{" "}
                {formatSuccessPercent(analyzerQuery.data.baseline.successRate)}{" "}
                success ·{" "}
                {formatSuccessPercent(
                  analyzerQuery.data.baseline.stabilityRate,
                )}{" "}
                stability
              </p>
            </div>
            <button
              onClick={() => setAnalyzerEnabled(false)}
              className="text-caption text-faint hover:text-secondary"
            >
              Dismiss
            </button>
          </div>
          <div className="space-y-2">
            {analyzerQuery.data.recommendations.map((rec, i) => {
              const successDeltaPp = Math.round(rec.successDelta * 100);
              const stabilityDeltaPp = Math.round(rec.stabilityDelta * 100);
              return (
                <div key={rec.label} className="flex items-start gap-2 text-xs">
                  <span className="shrink-0 font-bold text-sky-400">
                    {i + 1}.
                  </span>
                  <div>
                    <span className="text-secondary">
                      {rec.label}: {rec.currentValue} → {rec.adjustedValue}
                    </span>
                    <div className="text-faint mt-0.5">
                      Success: {formatSuccessPercent(rec.successRate)}
                      {successDeltaPp !== 0 && (
                        <span
                          className={
                            successDeltaPp > 0
                              ? "text-green-400"
                              : "text-red-400"
                          }
                        >
                          {" "}
                          ({successDeltaPp > 0 ? "+" : ""}
                          {successDeltaPp}pp)
                        </span>
                      )}
                      {" · "}Stability:{" "}
                      {formatSuccessPercent(rec.stabilityRate)}
                      {stabilityDeltaPp !== 0 && (
                        <span
                          className={
                            stabilityDeltaPp > 0
                              ? "text-green-400"
                              : "text-red-400"
                          }
                        >
                          {" "}
                          ({stabilityDeltaPp > 0 ? "+" : ""}
                          {stabilityDeltaPp}pp)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-caption text-faint mt-3">
            Full engine assumptions used with only the stated change. 200
            simulations each.
          </p>
        </div>
      ) : analyzerQuery.data?.diagnosis === "healthy" ? (
        <div className="text-faint rounded-lg border border-green-500/20 bg-green-950/20 p-3 text-xs">
          Your strategy is well-optimized — no single parameter change produces
          a meaningful improvement (&gt;{MEANINGFUL_CHANGE * 100}pp). Consider
          broader changes like increasing guaranteed income or adjusting your
          timeline.
          <button
            onClick={() => setAnalyzerEnabled(false)}
            className="text-caption text-faint hover:text-secondary ml-2"
          >
            Dismiss
          </button>
        </div>
      ) : analyzerQuery.isError ? (
        <div className="text-faint rounded-lg border border-red-500/20 bg-red-950/20 p-3 text-xs">
          Analysis failed. Try again or adjust your inputs.
          <button
            onClick={() => setAnalyzerEnabled(false)}
            className="text-caption text-faint hover:text-secondary ml-2"
          >
            Dismiss
          </button>
        </div>
      ) : analyzerQuery.data ? (
        <div className="text-faint rounded-lg border border-amber-500/20 bg-amber-950/20 p-3 text-xs">
          No parameter changes produce a meaningful improvement (&gt;
          {MEANINGFUL_CHANGE * 100}pp) for your current configuration. The
          biggest gains would come from changes outside strategy parameters
          (saving more, delaying retirement, increasing guaranteed income).
          <button
            onClick={() => setAnalyzerEnabled(false)}
            className="text-caption text-faint hover:text-secondary ml-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}
