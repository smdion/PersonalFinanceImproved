/** A working year's overflow to brokerage, by whose money it is (`moneyParent`). */
import { roundToCents, sumBy } from "../../utils/math";
import {
  PARENT_CATEGORY_VALUES,
  isRetirementParent,
  type ParentCategory,
} from "../../config/account-types";

export type OverflowByParent = Record<ParentCategory, number>;

/** Each parent's overflow from `amount`, rounded to cents. */
export function overflowByParent(
  amount: (parent: ParentCategory) => number,
): OverflowByParent {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- one entry per parent, from the parents' own list
  return Object.fromEntries(
    PARENT_CATEGORY_VALUES.map((parent) => [
      parent,
      roundToCents(amount(parent)),
    ]),
  ) as OverflowByParent;
}

/** No overflow, for either parent. */
export const noOverflow = () => overflowByParent(() => 0);

/** A working year's overflow that is all Retirement money. */
export const retirementOverflow = (amount: number) =>
  overflowByParent((parent) => (isRetirementParent(parent) ? amount : 0));

/** Each parent's overflow times `factor`, each part rounded to cents. */
export function scaleOverflow(
  overflow: OverflowByParent,
  factor: number,
): OverflowByParent {
  return overflowByParent((parent) => overflow[parent] * factor);
}

/** The year's whole overflow, both parents'. */
export function overflowTotal(overflow: OverflowByParent): number {
  return roundToCents(
    sumBy(PARENT_CATEGORY_VALUES, (parent) => overflow[parent]),
  );
}
