/** The engine CPU gates' verdicts: paired +10% and absolute +15%, a 2x slowdown failing both. */
import { describe, expect, it } from "vitest";
import {
  msPerTrial,
  pairedVerdict,
  releaseVerdict,
  type Measured,
} from "../../../scripts/perf/engine-cpu";

const run = (a: number, b: number): Measured => ({
  "e2e-d": { cpuMs: a, trials: 200 },
  "e2e-b": { cpuMs: b, trials: 200 },
});
const rounds = (factors: number[]) =>
  factors.map((f) => ({
    base: run(1000, 1000),
    head: run(1000 * f, 1000 * f),
  }));

describe("pairedVerdict", () => {
  it("passes noise of a few percent", () => {
    expect(pairedVerdict(rounds([0.985, 1.046, 1.003, 1.012, 1.034])).ok).toBe(
      true,
    );
  });

  it("passes exactly +10% and fails just over it", () => {
    expect(pairedVerdict(rounds([1.1, 1.1, 1.1, 1.1, 1.1])).ok).toBe(true);
    expect(pairedVerdict(rounds([1.11, 1.11, 1.11, 1.11, 1.11])).ok).toBe(
      false,
    );
  });

  it("reads the median round, so one noisy round neither fails nor passes it", () => {
    expect(pairedVerdict(rounds([1.0, 1.0, 1.0, 1.9, 1.9])).ok).toBe(true);
    expect(pairedVerdict(rounds([1.2, 1.2, 1.2, 0.5, 0.5])).ok).toBe(false);
  });

  it("fails a 2x slowdown", () => {
    const verdict = pairedVerdict(rounds([2, 2, 2, 2, 2]));
    expect(verdict.ok).toBe(false);
    expect(verdict.lines.at(-1)).toContain("+100.0%");
  });

  it("sums the households, so the slowest household weighs most", () => {
    const one = [{ base: run(1000, 100), head: run(1150, 100) }];
    expect(pairedVerdict(one).ok).toBe(false);
  });
});

describe("msPerTrial", () => {
  it("takes each household's median ms per trial over the runs", () => {
    expect(
      msPerTrial([run(2400, 1000), run(2600, 1200), run(2500, 9000)]),
    ).toEqual({
      "e2e-d": 12.5,
      "e2e-b": 6,
    });
  });
});

describe("releaseVerdict", () => {
  const recorded = {
    host: "runner-a",
    trials: 200,
    msPerTrial: { "e2e-d": 12, "e2e-b": 10 },
  };

  it("passes up to +15% per household", () => {
    expect(
      releaseVerdict(recorded, { "e2e-d": 13.8, "e2e-b": 9 }, "runner-a").ok,
    ).toBe(true);
  });

  it("fails one household over +15%", () => {
    const verdict = releaseVerdict(
      recorded,
      { "e2e-d": 12, "e2e-b": 11.6 },
      "runner-a",
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[1]).toContain("FAILED");
  });

  it("fails a 2x slowdown", () => {
    expect(
      releaseVerdict(recorded, { "e2e-d": 24, "e2e-b": 20 }, "runner-a").ok,
    ).toBe(false);
  });

  it("fails a household not measured", () => {
    expect(releaseVerdict(recorded, { "e2e-d": 12 }, "runner-a").ok).toBe(
      false,
    );
  });

  it("refuses to compare on another host", () => {
    const verdict = releaseVerdict(
      recorded,
      { "e2e-d": 12, "e2e-b": 10 },
      "runner-b",
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[0]).toContain("not run");
  });
});
