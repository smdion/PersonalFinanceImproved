/** The bracket target's room: its ceiling in gross income, the other income under it, the cap. */
import { roundToCents } from "../../../utils/math";
import {
  incomeCapForMarginalRate,
  type WithholdingBracket,
} from "../tax-estimation";

/** A bracket-filling year's target bracket: its gross-income ceiling, the year's other taxable
 *  income routing measured against it, and the Traditional room left under it (≥ 0). */
export type BracketRoom = {
  incomeCeiling: number;
  otherTaxableIncome: number;
  traditionalCap: number;
};

/** The routing input the room reads (`RouteBracketInfo`'s bracket fields). */
type BracketInput = {
  taxBrackets?: WithholdingBracket[];
  rothBracketTarget?: number;
  standardDeduction?: number;
  taxableSS: number;
};

/** The `rothBracketTarget` bracket's ceiling in gross income (`incomeCapForMarginalRate`).
 *  Infinity when there is no bracket data or target. */
function bracketIncomeCeiling(bracketInfo: BracketInput): number {
  if (
    !bracketInfo.taxBrackets ||
    bracketInfo.taxBrackets.length === 0 ||
    bracketInfo.rothBracketTarget == null
  ) {
    return Infinity;
  }
  return incomeCapForMarginalRate(
    bracketInfo.rothBracketTarget,
    bracketInfo.taxBrackets,
    bracketInfo.standardDeduction,
  );
}

/** The `rothBracketTarget` bracket's ceiling (in cents), the year's other taxable income
 *  (`taxableSS`: taxable Social Security, and pay in a work year) and the dollar cap on
 *  Traditional draws: the ceiling less that income. Ceiling and cap Infinity with no target. */
export function bracketRoomFor(bracketInfo: BracketInput): BracketRoom {
  const incomeCap = bracketIncomeCeiling(bracketInfo);
  const otherTaxableIncome = roundToCents(bracketInfo.taxableSS);
  if (incomeCap === Infinity)
    return {
      incomeCeiling: Infinity,
      otherTaxableIncome,
      traditionalCap: Infinity,
    };
  return {
    incomeCeiling: roundToCents(incomeCap),
    otherTaxableIncome,
    traditionalCap: roundToCents(
      Math.max(0, incomeCap - bracketInfo.taxableSS),
    ),
  };
}
