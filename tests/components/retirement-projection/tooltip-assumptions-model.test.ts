/** The Projection chart tooltip shows each year's own values: the plan's return and inflation
 *  with no ±, the year's raise, and what the Simulation's trials drew that year as the median
 *  and middle half. */
import { describe, expect, it } from "vitest";
import { yearAssumptionFields } from "@/components/retirement-projection/tooltip-assumptions.model";
import {
  likelyRateText,
  priceLevelText,
  spendingRaiseText,
} from "@/lib/config/display-labels";
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { MonteCarloPercentileBand } from "@/lib/pure/simulation/monte-carlo.types";

const settings = {
  annualInflation: "0.035",
  postRetirementInflation: "0.02",
  salaryAnnualIncrease: "0.03",
  withdrawalStrategy: "fixed",
};
const range = (p25: number, p50: number, p75: number) => ({ p25, p50, p75 });
const simulationBand = {
  assumptions: {
    expectedReturn: 0.06,
    volatility: 0.12,
    drawnReturn: range(0.01, 0.065, 0.12),
    inflation: {
      stdDev: 0.01,
      priceLevel: range(1.5, 1.6, 1.7),
      rate: range(0.028, 0.034, 0.041),
      raise: range(0.008, 0.014, 0.021),
    },
  },
} as MonteCarloPercentileBand;

const rowsOf = (
  phase: "accumulation" | "decumulation",
  changes: Partial<typeof settings> | Record<string, null> = {},
  band?: MonteCarloPercentileBand,
) =>
  Object.fromEntries(
    yearAssumptionFields(
      { ...settings, ...changes },
      undefined,
      [],
    )(
      { year: 2040, phase, annualizedReturnRate: 0.06 } as EngineYearProjection,
      band,
    ),
  );

describe("yearAssumptionFields", () => {
  it("a working year shows the plan's return, inflation and salary raise, no spending raise", () => {
    expect(rowsOf("accumulation")).toEqual({
      "Assumed return": "6.0%",
      Inflation: "3.5%",
      "Salary raise": "3.0%",
    });
  });

  it("a working year with no raise stored says Not set", () => {
    const rows = rowsOf("accumulation", { salaryAnnualIncrease: null });
    expect(rows["Salary raise"]).toBe("Not set");
  });

  it("a retirement year keeps inflation and shows the spending raise in dollars", () => {
    const rows = rowsOf("decumulation");
    expect(rows.Inflation).toBe("3.5%");
    expect(rows["Spending raise"]).toBe("2.0% (in dollars)");
    expect(rows["Salary raise"]).toBeUndefined();
  });

  it("the Simulation shows that year's drawn values, median and middle half, never ±", () => {
    const rows = rowsOf("decumulation", {}, simulationBand);
    expect(rows).toEqual({
      "Assumed return": "6.0%",
      "Simulation return": "6.5% (likely 1.0%–12.0%)",
      Inflation: "3.5%",
      "Simulation inflation": "3.4% (likely 2.8%–4.1%)",
      "Spending raise": "2.0% (in dollars)",
      "Simulation spending raise": "1.4% (likely 0.8%–2.1%)",
      "Prices vs today": "×1.60 (likely ×1.50–1.70)",
    });
    expect(Object.values(rows).join()).not.toContain("±");
  });

  it("shows the rates the engine runs: a stored 30% and a 25% raise are held at 20%", () => {
    const rows = rowsOf("decumulation", {
      annualInflation: "0.3",
      postRetirementInflation: "0.25",
    });
    expect(rows.Inflation).toBe("20.0%");
    expect(rows["Spending raise"]).toBe("20.0% (in dollars)");
  });

  it("a blank raise follows inflation, with no drawn raise of its own", () => {
    const rows = rowsOf(
      "decumulation",
      { postRetirementInflation: null },
      simulationBand,
    );
    expect(rows["Spending raise"]).toBe("Follow inflation");
    expect(rows["Simulation spending raise"]).toBeUndefined();
  });

  it("a strategy sized from the balance shows no spending raise", () => {
    const rows = rowsOf(
      "decumulation",
      { withdrawalStrategy: "constant_percentage" },
      simulationBand,
    );
    expect(rows["Spending raise"]).toBeUndefined();
    expect(rows["Simulation spending raise"]).toBeUndefined();
  });
});

describe("tooltip value text", () => {
  it("names the raise, the spread, or Follow inflation", () => {
    expect(spendingRaiseText(0.02)).toBe("2.0% (in dollars)");
    expect(spendingRaiseText(0.02, 0.01)).toBe(
      "2.0% ± 1.0%, moves with inflation",
    );
    expect(spendingRaiseText(null, 0.01)).toBe("Follow inflation");
  });

  it("a drawn rate and prices read as the median, then the likely middle half", () => {
    expect(likelyRateText(range(-0.02, 0.05, 0.1))).toBe(
      "5.0% (likely -2.0%–10.0%)",
    );
    expect(priceLevelText(range(1.1, 1.25, 1.4))).toBe(
      "×1.25 (likely ×1.10–1.40)",
    );
  });
});
