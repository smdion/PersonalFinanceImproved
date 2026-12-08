/**
 * A Simulation cut into trial ranges and joined back (trial-chunks.ts) gives the whole run's
 * result exactly: every figure, list and band, for any number of ranges.
 */
import { describe, it, expect } from "vitest";
import {
  calculateMonteCarlo,
  summarizeMonteCarlo,
} from "@/lib/pure/simulation/monte-carlo";
import {
  mergeTrialRecords,
  runTrialChunk,
  trialChunks,
} from "@/lib/pure/simulation/trial-chunks";
import {
  makeMCInput,
  makeTrinityInput,
} from "../../benchmarks/benchmark-helpers";

describe("trialChunks", () => {
  it("cuts the trials into contiguous ranges, in order, their sizes within one trial", () => {
    expect(trialChunks(10, 3)).toStrictEqual([
      { from: 0, to: 3 },
      { from: 3, to: 6 },
      { from: 6, to: 10 },
    ]);
    expect(trialChunks(500, 4).map((r) => r.to - r.from)).toStrictEqual([
      125, 125, 125, 125,
    ]);
  });

  it("never makes more ranges than trials, and always makes at least one", () => {
    expect(trialChunks(2, 4)).toStrictEqual([
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ]);
    expect(trialChunks(7, 0)).toStrictEqual([{ from: 0, to: 7 }]);
    expect(trialChunks(7, 1)).toStrictEqual([{ from: 0, to: 7 }]);
  });
});

describe("mergeTrialRecords", () => {
  // Retired, a 7% draw and inflation risk: some trials fail, and each trial has its own prices.
  const input = makeMCInput(
    makeTrinityInput({
      annualExpenses: 70_000,
      decumulationAnnualExpenses: 70_000,
    }),
    {
      numTrials: 120,
      seed: 9,
      inflationRisk: { meanRate: 0.03, stdDev: 0.01 },
    },
  );
  const whole = calculateMonteCarlo(input);

  it("exercises failures and per-trial prices", () => {
    expect(whole.successRate).toBeGreaterThan(0);
    expect(whole.successRate).toBeLessThan(1);
    expect(whole.distributions.failureAge).not.toBeNull();
  });

  it.each([1, 2, 3, 4, 7])(
    "%i ranges joined give the whole run's result",
    (parts) => {
      const records = trialChunks(input.numTrials, parts).map((range) =>
        runTrialChunk(input, range),
      );
      const joined = summarizeMonteCarlo(input, mergeTrialRecords(records), 0);
      expect({ ...joined, computeTimeMs: 0 }).toStrictEqual({
        ...whole,
        computeTimeMs: 0,
      });
    },
  );

  it("counts progress within each range", () => {
    const calls: [number, number][] = [];
    runTrialChunk(input, { from: 60, to: 120 }, (done, total) =>
      calls.push([done, total]),
    );
    expect(calls[0]).toStrictEqual([0, 60]);
    expect(calls.at(-1)).toStrictEqual([60, 60]);
    expect(calls.every(([, total]) => total === 60)).toBe(true);
  });
});
