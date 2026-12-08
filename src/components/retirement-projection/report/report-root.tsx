/** Orchestrator for the print-only retirement advisor report: builds the
 *  narrative once (lib/pure/advice/report) and renders each section. Mounted
 *  only after `checkReportGate` passes, so `mcResult` is always real. */
import type { ProjectionResult } from "@/lib/pure/engine/types/index";
import type { MonteCarloResult } from "@/lib/pure/simulation/monte-carlo.types";
import type { PerPersonSettings } from "@/components/retirement/sections/types";
import type { BracketOptimizerResult } from "@/lib/pure/retirement/withdrawal-bracket-optimizer";
import { buildReportNarrative } from "@/lib/pure/advice/report";
import type { ReportCoastFire } from "@/lib/pure/advice/report/executive-summary";
import { ReportCover } from "./report-cover";
import { ReportExecutiveSummarySection } from "./report-executive-summary";
import { ReportStrategyNarrativeSection } from "./report-strategy-narrative";
import { ReportRiskAnalysisSection } from "./report-risk-analysis";
import { ReportRiskWatchlistSection } from "./report-risk-watchlist";
import { ReportActionItemsSection } from "./report-action-items";
import { ReportYearTable } from "./report-year-table";
import {
  ReportAssumptionsSummary,
  type ReportEngineSettings,
} from "./report-assumptions-summary";
import { ReportFooter } from "./report-header";

export function ReportRoot({
  projectionResult,
  mcResult,
  deflate,
  coastFire,
  peopleNames,
  generatedAt,
  engineSettings,
  perPersonSettings,
  bracketOptimizerResult,
}: {
  projectionResult: ProjectionResult;
  mcResult: MonteCarloResult;
  deflate: (value: number, year: number) => number;
  coastFire: ReportCoastFire;
  peopleNames: string[];
  generatedAt: Date;
  engineSettings: ReportEngineSettings;
  perPersonSettings?: NonNullable<PerPersonSettings>;
  bracketOptimizerResult?: BracketOptimizerResult | null;
}) {
  const narrative = buildReportNarrative(projectionResult, mcResult, {
    deflate,
    coastFire,
    bracketOptimizerResult,
  });

  return (
    <div>
      <ReportCover
        peopleNames={peopleNames}
        generatedAt={generatedAt}
        verdict={narrative.executiveSummary.verdict}
      />
      <ReportExecutiveSummarySection summary={narrative.executiveSummary} />
      <ReportRiskAnalysisSection
        narrative={narrative.risk}
        bandPoints={narrative.riskBandPoints}
      />
      <ReportStrategyNarrativeSection strategy={narrative.withdrawalStrategy} />
      <ReportRiskWatchlistSection watchlist={narrative.watchlist} />
      <ReportActionItemsSection actionItems={narrative.actionItems} />
      <div style={{ pageBreakBefore: "always" }}>
        <ReportYearTable rows={narrative.yearTableRows} />
      </div>
      <ReportAssumptionsSummary
        settings={engineSettings}
        perPersonSettings={perPersonSettings}
        {...narrative.noteYears}
      />
      <ReportFooter generatedAt={generatedAt} />
    </div>
  );
}
