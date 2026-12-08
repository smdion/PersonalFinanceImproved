import { SIMULATION_CONFIDENCE_THRESHOLD } from "@/lib/constants";

/** Where a Simulation rate (success, spending or budget stability) turns
 *  green (the one Simulation bar), else amber, else red — the dashboard and
 *  the strategy comparison. */
export const SIMULATION_RATE_TONES = {
  green: SIMULATION_CONFIDENCE_THRESHOLD,
  amber: 0.75,
} as const;

/** The classes of each tone, by where a rate shows: the hero's ring and its label, the strategy
 *  comparison's table cells, and the dashboard card's line. */
const SIMULATION_TONE_CLASS = {
  green: {
    ring: "stroke-green-500",
    ringText: "text-green-500",
    tableText: "text-green-400",
    cardText: "text-green-700",
  },
  amber: {
    ring: "stroke-yellow-500",
    ringText: "text-yellow-500",
    tableText: "text-yellow-400",
    cardText: "text-amber-800",
  },
  red: {
    ring: "stroke-red-500",
    ringText: "text-red-500",
    tableText: "text-red-400",
    cardText: "text-red-700",
  },
} as const;

export function simulationRateTone(rate: number): "green" | "amber" | "red" {
  if (rate >= SIMULATION_RATE_TONES.green) return "green";
  if (rate >= SIMULATION_RATE_TONES.amber) return "amber";
  return "red";
}

/** The classes for a Simulation rate's tone. */
export function simulationToneClass(rate: number) {
  return SIMULATION_TONE_CLASS[simulationRateTone(rate)];
}
