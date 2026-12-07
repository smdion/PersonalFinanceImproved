// Why the relocation tool reads a scenario differently from what was typed: facts the resolvers
// emit and the UI words (display-labels/relocation.ts).

/** The two budgets a relocation comparison holds. */
export const RELOCATION_SIDES = ["current", "relocation"] as const;
export type RelocationSide = (typeof RELOCATION_SIDES)[number];

/** Why a year adjustment can't be spent. */
export const YEAR_ADJUSTMENT_GAPS = [
  "profile-gone",
  "no-column",
  "negative-amount",
] as const;
export type YearAdjustmentGap = (typeof YEAR_ADJUSTMENT_GAPS)[number];

export type RelocationReason =
  | {
      kind: "typed-amount-below-zero";
      side: RelocationSide;
      monthly: number;
    }
  | { kind: "year-adjustment-gap"; year: number; gap: YearAdjustmentGap }
  | { kind: "fi-not-reached-by-retirement" };

/** A reason's identity: the card and the FI projection can each send one fact. */
export function relocationReasonKey(reason: RelocationReason): string {
  switch (reason.kind) {
    case "typed-amount-below-zero":
      return `${reason.kind}:${reason.side}:${reason.monthly}`;
    case "year-adjustment-gap":
      return `${reason.kind}:${reason.year}:${reason.gap}`;
    case "fi-not-reached-by-retirement":
      return reason.kind;
  }
}
