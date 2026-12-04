/** A contribution slot's Portfolio part, per tax part. */
import { roundToCents } from "../../utils/math";
import type { AccumulationSlot } from "./types/routing";

type PortfolioFields = Pick<
  AccumulationSlot,
  "portfolioContrib" | "portfolioRothContribution"
>;

/** The slot's Portfolio money in each tax part: Roth as stored,
 *  Traditional the rest of `portfolioContrib`. A slot routed without
 *  specs holds no Portfolio money. */
export function slotPortfolioParts(slot: PortfolioFields): {
  roth: number;
  traditional: number;
} {
  const { portfolioContrib, portfolioRothContribution } = slot;
  if (portfolioContrib === undefined) return { roth: 0, traditional: 0 };
  if (portfolioRothContribution === undefined)
    throw new Error("A slot's Portfolio part has no Roth part");
  return {
    roth: portfolioRothContribution,
    traditional: roundToCents(portfolioContrib - portfolioRothContribution),
  };
}

/** The slot's Portfolio fields with each tax part's Portfolio money times
 *  `ratio`, held within its (already scaled) tax part; none without specs. */
export function proRatedPortfolioParts(
  slot: PortfolioFields &
    Pick<AccumulationSlot, "rothContrib" | "traditionalContrib">,
  ratio: number,
): PortfolioFields {
  if (slot.portfolioContrib === undefined) return {};
  const kept = slotPortfolioParts(slot);
  const roth = roundToCents(Math.min(kept.roth * ratio, slot.rothContrib));
  const traditional = roundToCents(
    Math.min(kept.traditional * ratio, slot.traditionalContrib),
  );
  return {
    portfolioContrib: roundToCents(roth + traditional),
    portfolioRothContribution: roth,
  };
}
