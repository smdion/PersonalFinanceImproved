import { describe, expect, it } from "vitest";
import {
  simulationRateTone,
  simulationToneClass,
} from "@/lib/config/simulation-tones";

describe("simulationToneClass", () => {
  it("reads each place's classes from the rate's tone", () => {
    expect(simulationRateTone(0.95)).toBe("green");
    expect(simulationToneClass(0.95)).toEqual({
      ring: "stroke-green-500",
      ringText: "text-green-500",
      tableText: "text-green-400",
      cardText: "text-green-700",
    });
    expect(simulationToneClass(0.8).tableText).toBe("text-yellow-400");
    expect(simulationToneClass(0.8).cardText).toBe("text-amber-800");
    expect(simulationToneClass(0.3).ring).toBe("stroke-red-500");
  });
});
