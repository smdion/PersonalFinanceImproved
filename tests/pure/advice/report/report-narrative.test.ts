/* eslint-disable no-restricted-syntax -- as unknown as casts build minimal ProjectionResult/MonteCarloResult/EngineDecumulationYear fixtures without every unrelated engine field */
import { describe, it, expect } from "vitest";
import { buildReportNarrative } from "@/lib/pure/advice/report";
import type {
  ProjectionResult,
  EngineDecumulationYear,
} from "@/lib/pure/engine/types/index";
import type { MonteCarloResult } from "@/lib/pure/simulation/monte-carlo.types";

const noopDeflate = (v: number) => v;

function distribution(median: number) {
  return {
    min: 0,
    p5: 0,
    p10: 0,
    p25: 0,
    median,
    p75: 0,
    p90: 0,
    p95: 0,
    max: 0,
    mean: 0,
    stdDev: 0,
  };
}

const mcResult = {
  successRate: 0.95,
  spendingStabilityRate: 0.95,
  budgetStabilityRate: 0.95,
  penaltyAvoidedShortfallRate: 0,
  medianPenaltyAvoidedShortfallPV: 0,
  medianEndBalance: 500000,
  meanEndBalance: 520000,
  percentileBands: [],
  distributions: {
    terminalBalance: distribution(500000),
    failureAge: null,
    sustainableWithdrawal: distribution(45000),
    sustainableWithdrawalPV: distribution(42000),
  },
  worstCase: { p5FailureAge: null, p5EndBalance: 100000 },
  today: {
    percentileBands: [],
    terminalBalance: distribution(250000),
    medianEndBalance: 250000,
    p5EndBalance: 50000,
  },
} as unknown as MonteCarloResult;

function decumYear(
  overrides: Partial<EngineDecumulationYear> = {},
): EngineDecumulationYear {
  return {
    year: 2040,
    age: 65,
    phase: "decumulation",
    totalWithdrawal: 50000,
    taxCost: 5000,
    rmdOverrodeRouting: false,
    rmdShortfallAmount: 0,
    rmdExcessAmount: 0,
    qcdAmount: 0,
    rothConversionIrmaaCapped: false,
    irmaaCost: 0,
    acaStatus: "kept",
    acaMagiHeadroom: 0,
    rothConversionAmount: 0,
    config: {},
    ...overrides,
  } as unknown as EngineDecumulationYear;
}

function narrativeFor(projectionByYear: unknown[]) {
  const projectionResult = {
    projectionByYear,
    firstOverflowYear: null,
    firstOverflowAge: null,
    firstOverflowAmount: null,
    retirementDepletionYear: null,
    retirementDepletionAge: null,
    sustainableWithdrawal: 50000,
    firstDecumulationYearStatedNeed: 48000,
    accountDepletions: [],
    warnings: [],
  } as unknown as ProjectionResult;
  return buildReportNarrative(projectionResult, mcResult, {
    deflate: noopDeflate,
  });
}

describe("buildReportNarrative noteYears", () => {
  it("counts the retirement years past each note's cent threshold", () => {
    const narrative = narrativeFor([
      { year: 2030, age: 55, phase: "accumulation", rmdExcessAmount: 900 },
      decumYear({ year: 2040, rmdExcessAmount: 1200, qcdAmount: 0.01 }),
      decumYear({ year: 2041, rmdExcessAmount: 0.02, qcdAmount: 500 }),
      decumYear({ year: 2042, rothConversionIrmaaCapped: true }),
      decumYear({ year: 2043 }),
    ]);
    expect(narrative.noteYears).toEqual({
      rmdExcessYears: 2,
      qcdYears: 1,
      irmaaCappedRothYears: 1,
    });
  });

  it("counts none when no retirement year has a note", () => {
    expect(narrativeFor([decumYear()]).noteYears).toEqual({
      rmdExcessYears: 0,
      qcdYears: 0,
      irmaaCappedRothYears: 0,
    });
  });
});
