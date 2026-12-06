import { describe, it, expect } from "vitest";
import {
  baselineRateNote,
  readsOwnSimulation,
  showsSimulationLine,
  type ProjectionView,
} from "@/components/retirement-projection/simulation-line-view";

const run = { deterministicProjection: { projectionByYear: [] } };

describe("showsSimulationLine", () => {
  it.each<[ProjectionView, boolean]>([
    ["baseline", false],
    ["coastFire", true],
    ["coastFireToday", true],
    ["coastFireCustom", true],
    ["rateSeeded", true],
  ])("the %s view with its run: %s", (view, expected) => {
    expect(readsOwnSimulation(view)).toBe(expected);
    expect(showsSimulationLine(view, run)).toBe(expected);
    expect(baselineRateNote(view, run)).toBe(
      expected ? "median rate" : "fixed returns",
    );
  });

  it.each<ProjectionView>([
    "baseline",
    "coastFire",
    "coastFireToday",
    "coastFireCustom",
    "rateSeeded",
  ])("the %s view without its run reads the main projection", (view) => {
    for (const absent of [null, undefined]) {
      expect(showsSimulationLine(view, absent)).toBe(false);
      expect(baselineRateNote(view, absent)).toBe("fixed returns");
    }
  });
});
