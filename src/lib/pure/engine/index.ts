/** The projection engine's public API: code outside `lib/pure/engine` imports
 *  values from here, and types and input schemas from `./types` (module map:
 *  ARCHITECTURE.md). `@public`: documented in DESIGN.md, kept for knip. */
export {
  calculateProjection,
  firstSpendingYear,
  spendingYears,
} from "./projection";
export { isWorkingYear } from "./projection-year-handlers/year-phase";
export { yearlyDraw, yearlyRate } from "./yearly-rate";
export { openingParts, syntheticOpeningParts } from "./opening-parts";
export { specOwners } from "./opening-state";
export { conversionOff } from "./conversion-room";
export { contributionGrowth } from "./contribution-projection";
export { resolveDecumulationConfig } from "./override-resolution";
export { budgetShareLeft } from "./expense-endings";
export { retirementSpendingGrowth } from "./inflation-path";

export {
  estimateEffectiveTaxRate,
  /** @public */ incomeCapForMarginalRate,
  /** @public */ marginalRateAboveTarget,
  /** @public */ computeTaxableSS,
} from "./tax-estimation";

export type { /** @public */ WithholdingBracket } from "./tax-estimation";

export {
  /** @public */ walkDiscretionaryDraw,
} from "./withdrawal-cost-ranking";
export type { /** @public */ DrawSegment } from "./withdrawal-cost-ranking";
export type {
  WithdrawalSourceKind,
  /** @public */ DrawState,
} from "./draw-position";

export { gapUnmetNeedMaterial, shortfallFloor } from "./gap-year-draw";
