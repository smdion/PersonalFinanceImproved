/** The retirement-rate ceiling on a working year's contribution slots. */
import { roundToCents, sumBy } from "../../../utils/math";
import { remainingRoom } from "../contribution-routing";
import { scaleRetirementPart } from "../overflow-by-parent";
import type { OverflowByParent } from "../overflow-by-parent";
import { slotPortfolioParts } from "../slot-portfolio-part";
import type { AccumulationSlot } from "../types/routing";
import type { resolveAccumulationConfig } from "../override-resolution";
import {
  retirementRateCeiling,
  type ContributionState,
} from "@/lib/pure/contributions/contribution-state";

/** Scales the spec slots' retirement money down to the rate an override set for the year, in
 *  place. Returns the scale (null under the ceiling) and the overflow by parent, Retirement's part
 *  scaled with the slots. */
export function applyRateCeiling(
  slots: AccumulationSlot[],
  contribution: ContributionState,
  projectedSalary: number,
  config: ReturnType<typeof resolveAccumulationConfig>,
  proRate: number,
  specOverflow: OverflowByParent,
): { scale: number | null; specOverflow: OverflowByParent } {
  // Only a rate an override sets (or a pause) caps the year. It caps retirement money only;
  // Portfolio-parented specs keep their amounts, so adding Portfolio savings never shrinks a 401(k).
  if (!config.contributionRateSet && contribution.kind !== "paused")
    return { scale: null, specOverflow };
  const portfolioPart = (s: AccumulationSlot) => s.portfolioContrib ?? 0;
  const retirementTotal = roundToCents(
    sumBy(slots, (s) => s.employeeContrib - portfolioPart(s)),
  );
  const rateCeiling = retirementRateCeiling(
    contribution,
    roundToCents(
      projectedSalary * Math.max(0, config.contributionRate) * proRate,
    ),
  );
  if (rateCeiling.kind === "at" && retirementTotal > rateCeiling.amount) {
    const scale = rateCeiling.amount / retirementTotal;
    // Each part's Portfolio money kept, the rest (Retirement's) scaled.
    const scaled = (part: number, kept: number) => kept + (part - kept) * scale;
    for (const slot of slots) {
      const kept = slotPortfolioParts(slot);
      const newEmployee = roundToCents(
        scaled(slot.employeeContrib, portfolioPart(slot)),
      );
      slot.rothContrib = roundToCents(scaled(slot.rothContrib, kept.roth));
      slot.traditionalContrib = roundToCents(
        scaled(slot.traditionalContrib, kept.traditional),
      );
      slot.employeeContrib = newEmployee;
      slot.remainingSpace = remainingRoom(slot, newEmployee);
    }
    // Retirement's overflow in the overflow target's slot scaled with the
    // rest; Portfolio's is that slot's kept Portfolio part.
    return { scale, specOverflow: scaleRetirementPart(specOverflow, scale) };
  }
  return { scale: null, specOverflow };
}
