/**
 * The one check for whether a Simulation can run (simulationNotConfigured),
 * and the engine's refusal when there is nothing to draw returns from,
 * instead of running every trial at 0%.
 */
import { describe, it, expect } from "vitest";
import {
  calculateMonteCarlo,
  simulationNotConfigured,
  SimulationNotConfiguredError,
} from "@/lib/pure/simulation/monte-carlo";
import {
  ASSET_CLASSES,
  makeTrinityInput,
  makeMCInput,
} from "../../benchmarks/benchmark-helpers";

const input = (over: Parameters<typeof makeMCInput>[1]) =>
  makeMCInput(makeTrinityInput(), { numTrials: 50, ...over });

/** US and international stocks each .9 with bonds but −.9 with each other:
 *  no three returns can be correlated so (smallest eigenvalue −.8). */
const CONTRADICTORY = [
  { classAId: 1, classBId: 2, correlation: -0.9 },
  { classAId: 1, classBId: 3, correlation: 0.9 },
  { classAId: 2, classBId: 3, correlation: 0.9 },
];

describe("simulationNotConfigured", () => {
  const { assetClasses, glidePath, correlations } = input({});
  const found = { found: true };

  it("a named preset the database lacks", () => {
    expect(
      simulationNotConfigured(
        { found: false },
        assetClasses,
        glidePath,
        correlations,
      ),
    ).toBe("no_presets");
  });

  it("no asset classes, or no glide path", () => {
    expect(simulationNotConfigured(found, [], glidePath, correlations)).toBe(
      "no_asset_classes",
    );
    expect(simulationNotConfigured(found, assetClasses, [], correlations)).toBe(
      "no_glide_path",
    );
  });

  it("a glide path that puts no weight on any active class", () => {
    expect(
      simulationNotConfigured(
        found,
        assetClasses,
        [{ age: 30, allocations: { 999: 1 } }],
        correlations,
      ),
    ).toBe("no_glide_path");
  });

  it("an age whose active-class weights don't add up to 100%", () => {
    // Class 1 only: the rest of the mix sits on classes that aren't active.
    expect(
      simulationNotConfigured(
        found,
        [assetClasses[0]!],
        glidePath,
        correlations,
      ),
    ).toBe("glide_path_mismatch");
  });

  it("float rounding in a mix that adds up to 100% is not a mismatch", () => {
    const weights = { 1: 0.57, 2: 0.3, 3: 0.09, 4: 0.03, 5: 0.01 };
    expect(Object.values(weights).reduce((a, b) => a + b, 0)).not.toBe(1);
    expect(
      simulationNotConfigured(
        found,
        assetClasses,
        [{ age: 35, allocations: weights }],
        correlations,
      ),
    ).toBeNull();
  });

  it("a mix that adds up runs", () => {
    expect(
      simulationNotConfigured(found, assetClasses, glidePath, correlations),
    ).toBeNull();
    expect(
      simulationNotConfigured(null, assetClasses, glidePath, correlations),
    ).toBeNull();
  });

  it("correlations no set of returns can have", () => {
    expect(
      simulationNotConfigured(found, assetClasses, glidePath, CONTRADICTORY),
    ).toBe("correlations_not_psd");
  });

  it("perfectly correlated classes are semidefinite, so they run", () => {
    expect(
      simulationNotConfigured(found, assetClasses, glidePath, [
        { classAId: 1, classBId: 2, correlation: 1 },
      ]),
    ).toBeNull();
  });

  it("perfectly correlated classes that disagree with a third are refused", () => {
    // Classes 1 and 2 move as one, yet class 3 is 0 with one and .5 with the
    // other: determinant 1·(1 − .25) − 1·(1 − 0) = −.25.
    expect(
      simulationNotConfigured(found, assetClasses, glidePath, [
        { classAId: 1, classBId: 2, correlation: 1 },
        { classAId: 1, classBId: 3, correlation: 0 },
        { classAId: 2, classBId: 3, correlation: 0.5 },
      ]),
    ).toBe("correlations_not_psd");
  });

  it("a correlation that isn't a number is refused", () => {
    expect(
      simulationNotConfigured(found, assetClasses, glidePath, [
        { classAId: 1, classBId: 2, correlation: Number.NaN },
      ]),
    ).toBe("correlations_not_psd");
  });
});

describe("the engine with nothing to draw returns from", () => {
  it("refuses to run without asset classes", () => {
    expect(() =>
      calculateMonteCarlo(input({ assetClasses: [], correlations: [] })),
    ).toThrow(SimulationNotConfiguredError);
  });

  it("refuses to run without a glide path", () => {
    expect(() => calculateMonteCarlo(input({ glidePath: [] }))).toThrow(
      /No glide path/,
    );
  });

  it("a pair naming a class that isn't active doesn't count as provided", () => {
    // Two active classes need one pair; the only stored pair names class 9.
    const { warnings } = calculateMonteCarlo(
      input({
        numTrials: 2,
        assetClasses: [ASSET_CLASSES[0]!, ASSET_CLASSES[2]!],
        correlations: [{ classAId: 1, classBId: 9, correlation: 0.5 }],
        glidePath: [{ age: 30, allocations: { 1: 0.6, 3: 0.4 } }],
      }),
    );
    expect(warnings).toContain(
      "Missing 1 of 1 correlation pairs — missing pairs default to 0 (uncorrelated)",
    );
  });

  it("names a self-pair and a pair stored twice with different values", () => {
    const { warnings } = calculateMonteCarlo(
      input({
        numTrials: 2,
        assetClasses: [ASSET_CLASSES[0]!, ASSET_CLASSES[2]!],
        correlations: [
          { classAId: 1, classBId: 1, correlation: 0.5 },
          { classAId: 1, classBId: 3, correlation: 0.2 },
          { classAId: 3, classBId: 1, correlation: 0.4 },
        ],
        glidePath: [{ age: 30, allocations: { 1: 0.6, 3: 0.4 } }],
      }),
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("with itself");
    expect(warnings[1]).toContain("two different correlations");
  });

  it("refuses to run on contradictory correlations", () => {
    expect(() =>
      calculateMonteCarlo(input({ correlations: CONTRADICTORY })),
    ).toThrow(/positive semidefinite/);
  });
});
