/**
 * The Simulation's not-configured messages: one for each reason, each saying the
 * simulation can't run.
 * Covers: SIMULATION_NOT_CONFIGURED_MESSAGE.
 */
import { describe, it, expect } from "vitest";
import { SIMULATION_NOT_CONFIGURED_MESSAGE } from "@/lib/pure/simulation/not-configured";

describe("SIMULATION_NOT_CONFIGURED_MESSAGE", () => {
  it("names each reason a Simulation can't run", () => {
    expect(Object.keys(SIMULATION_NOT_CONFIGURED_MESSAGE).sort()).toEqual([
      "correlations_not_psd",
      "glide_path_mismatch",
      "no_asset_classes",
      "no_glide_path",
      "no_presets",
    ]);
  });

  it("tells the household the simulation can't run", () => {
    for (const message of Object.values(SIMULATION_NOT_CONFIGURED_MESSAGE))
      expect(message).toMatch(/can't run\.$/);
  });
});
