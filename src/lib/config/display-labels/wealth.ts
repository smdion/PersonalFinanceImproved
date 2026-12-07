// Wealth progress labels: the wealth score's tiers and milestone statuses.

import { WEALTH_TIER_PAW_MIN, WEALTH_TIER_UAW_MAX } from "@/lib/constants";

// ---------------------------------------------------------------------------
// Wealth score tier labels (shared by MetricsRow + Financial Checkup)
// ---------------------------------------------------------------------------

type WealthTier = "paw" | "aaw" | "uaw";

/** Derive the wealth tier and display label from a wealth-formula score
 *  (net worth ÷ expected net worth). PAW at 2× or more, UAW at ½ or less,
 *  AAW in between — The Millionaire Next Door's bands. */
export function wealthScoreTier(aawScore: number): {
  tier: WealthTier;
  label: string;
  shortLabel: string;
} {
  if (aawScore >= WEALTH_TIER_PAW_MIN) {
    return {
      tier: "paw",
      label: "PAW — Prodigious Accumulator",
      shortLabel: "PAW — Prodigious",
    };
  }
  if (aawScore > WEALTH_TIER_UAW_MAX) {
    return {
      tier: "aaw",
      label: "AAW — Average Accumulator",
      shortLabel: "AAW — Average",
    };
  }
  return {
    tier: "uaw",
    label: "UAW — Under Accumulator",
    shortLabel: "UAW — Under",
  };
}

// ---------------------------------------------------------------------------
// Milestone statuses (Milestones page)
// ---------------------------------------------------------------------------

export const MILESTONE_STATUS_LABELS: Record<
  "reached" | "onTrack" | "behind" | "unknown",
  string
> = {
  reached: "Reached",
  onTrack: "On track",
  behind: "Behind",
  unknown: "Not enough data",
};

/** The Housing and paid-off home milestones' headline when no mortgage is owed. */
export const NO_MORTGAGE_OWED_HEADLINE = {
  paidOff: "Mortgage paid off",
  none: "No mortgage on file",
} as const;
