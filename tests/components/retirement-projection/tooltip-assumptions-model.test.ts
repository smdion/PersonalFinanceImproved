/** The Projection chart tooltip names both growth rates: inflation every year, plus the
 *  salary raise while working and a raise strategy's spending raise in retirement. */
import { describe, expect, it } from "vitest";
import { yearAssumptionFields } from "@/components/retirement-projection/tooltip-assumptions.model";
import { spendingRaiseText } from "@/lib/config/display-labels";
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { MonteCarloPercentileBand } from "@/lib/pure/simulation/monte-carlo.types";

const settings = {
  annualInflation: "0.035",
  postRetirementInflation: "0.02",
  salaryAnnualIncrease: "0.03",
  withdrawalStrategy: "fixed",
};
const simulationBand = {
  assumptions: {
    expectedReturn: 0.06,
    volatility: 0.12,
    inflation: {
      stdDev: 0.01,
      priceLevel: { p25: 1.5, p50: 1.6, p75: 1.7 },
    },
  },
} as MonteCarloPercentileBand;

const fieldsOf = (
  phase: "accumulation" | "decumulation",
  changes: Partial<typeof settings> | Record<string, null> = {},
  band?: MonteCarloPercentileBand,
) =>
  yearAssumptionFields(
    { ...settings, ...changes },
    undefined,
    [],
  )(
    { year: 2040, phase, annualizedReturnRate: 0.06 } as EngineYearProjection,
    band,
  );

describe("yearAssumptionFields", () => {
  it("a working year shows inflation and the salary raise, no spending raise", () => {
    const fields = fieldsOf("accumulation");
    expect(fields._inflation).toBe(0.035);
    expect(fields._salaryRaise).toBe("3.0%");
    expect(fields._spendingRaise).toBeUndefined();
  });

  it("a working year with no raise stored says Not set", () => {
    const fields = fieldsOf("accumulation", { salaryAnnualIncrease: null });
    expect(fields._salaryRaise).toBe("Not set");
  });

  it("a retirement year keeps inflation and shows the spending raise in dollars", () => {
    const fields = fieldsOf("decumulation");
    expect(fields._inflation).toBe(0.035);
    expect(fields._spendingRaise).toBe("2.0% (in dollars)");
    expect(fields._salaryRaise).toBeUndefined();
  });

  it("in the Simulation the spending raise moves with inflation's spread", () => {
    const fields = fieldsOf("decumulation", {}, simulationBand);
    expect(fields._spendingRaise).toBe("2.0% ± 1.0%, moves with inflation");
  });

  it("shows the rates the engine runs: a stored 30% and a 25% raise are held at 20%", () => {
    const fields = fieldsOf("decumulation", {
      annualInflation: "0.3",
      postRetirementInflation: "0.25",
    });
    expect(fields._inflation).toBe(0.2);
    expect(fields._spendingRaise).toBe("20.0% (in dollars)");
  });

  it("a blank raise follows inflation", () => {
    const fields = fieldsOf(
      "decumulation",
      { postRetirementInflation: null },
      simulationBand,
    );
    expect(fields._spendingRaise).toBe("Follow inflation");
  });

  it("a strategy sized from the balance shows no spending raise", () => {
    const fields = fieldsOf("decumulation", {
      withdrawalStrategy: "constant_percentage",
    });
    expect(fields._spendingRaise).toBeUndefined();
  });
});

describe("spendingRaiseText", () => {
  it("names the raise, the spread, or Follow inflation", () => {
    expect(spendingRaiseText(0.02)).toBe("2.0% (in dollars)");
    expect(spendingRaiseText(0.02, 0.01)).toBe(
      "2.0% ± 1.0%, moves with inflation",
    );
    expect(spendingRaiseText(null, 0.01)).toBe("Follow inflation");
  });
});
