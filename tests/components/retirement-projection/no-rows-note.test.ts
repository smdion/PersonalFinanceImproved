import { describe, expect, it } from "vitest";
import {
  NO_ACCOUNTS_NOTE,
  noRowsNote,
} from "@/components/retirement-projection/no-rows-note";

describe("noRowsNote", () => {
  it("says no accounts are entered yet on an Advanced run", () => {
    const state = {
      projectionView: "baseline",
      simulationTaxMode: "advanced",
    } as const;
    expect(noRowsNote(state, "table")).toBe(NO_ACCOUNTS_NOTE);
  });

  it("says no accounts are entered yet when Simple mode is set but the baseline run is shown", () => {
    const state = {
      projectionView: "baseline",
      simulationTaxMode: "simple",
    } as const;
    expect(noRowsNote(state, "personView")).toBe(NO_ACCOUNTS_NOTE);
  });

  it("keeps Simple tax mode's wording on a Simple-mode Rate-Seeded run", () => {
    const state = {
      projectionView: "rateSeeded",
      simulationTaxMode: "simple",
    } as const;
    expect(noRowsNote(state, "balanceBars")).toMatch(/Simple tax mode/);
    expect(noRowsNote(state, "table")).toMatch(/Simple tax mode/);
  });
});
