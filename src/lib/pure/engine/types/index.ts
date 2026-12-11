/** The engine's types and its stored inputs' Zod schemas, for code outside the
 *  engine (engine-through-index allows this file and ../index.ts). UI code
 *  imports from here type-only, so the schemas stay out of its bundle. */
export type * from "./accumulation";
export type * from "./contribution-spec";
export type * from "./contribution-spec-account";
export type * from "./retirement-contribution-slice";
export type * from "./decumulation";
export type * from "./routing";
export type * from "./projection-result";
export type * from "./year-overrides";
export type { SpendingSourceFacts } from "./year-account-view";
export {
  decumulationDefaultsInputSchema,
  decumulationOverrideArraySchema,
  lumpSumSchema,
  storedWithdrawalOrderSchema,
  storedWithdrawalSplitsSchema,
} from "./overrides.schema";
