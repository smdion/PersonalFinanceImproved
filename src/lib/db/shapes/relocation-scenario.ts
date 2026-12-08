/**
 * relocation_scenarios.params: one field schema for what a stored scenario holds, which both
 * Relocation queries take, and the save's narrower one. Only the save refuses; a query names what
 * it can't spend (readTypedAmounts, resolveYearAdjustments).
 */
import { z } from "zod/v4";
import { zCentsNumber, zId, zInt4, zYear } from "@/lib/utils/zod-fields";

/** A Relocation year adjustment as stored and as both queries take it; a profile id naming no
 *  profile (0 included) reads as a gone profile. */
export const yearAdjustmentSchema = z.object({
  year: zYear,
  monthlyExpenses: zCentsNumber,
  profileId: zInt4.optional(),
  budgetColumn: zInt4.min(0).optional(),
  notes: z.string().optional(),
});

/** A Relocation large purchase: the save, the analysis and the projection all take this shape. */
export const largePurchaseSchema = z.object({
  name: z.string(),
  purchasePrice: zCentsNumber.min(0),
  downPaymentPercent: z.number().min(0).max(1).optional(),
  loanRate: z.number().min(0).max(1).optional(),
  loanTermYears: z.number().int().min(0).max(50).optional(),
  ongoingMonthlyCost: zCentsNumber.min(0).optional(),
  saleProceeds: zCentsNumber.min(0).optional(),
  purchaseYear: zYear,
});

/** A Relocation comparison's fields as a stored scenario holds them; a query request can leave
 *  out the optional ones. A profile id naming no profile (0 included) reads as a gone one. */
export const relocationScenarioFieldsSchema = z.object({
  currentProfileId: zInt4,
  currentBudgetColumn: zInt4.min(0),
  currentExpenseOverride: zCentsNumber.nullable().default(null),
  relocationProfileId: zInt4,
  relocationBudgetColumn: zInt4.min(0),
  relocationExpenseOverride: zCentsNumber.nullable().default(null),
  yearAdjustments: z.array(yearAdjustmentSchema).default([]),
  largePurchases: z.array(largePurchaseSchema).default([]),
  currentContributionProfileId: zInt4.nullable().default(null),
  relocationContributionProfileId: zInt4.nullable().default(null),
  moveYear: zYear.nullable().default(null),
});

/** Both Relocation queries' input: the scenario's fields and the request's Salary Profile (null:
 *  the active one), which both scenarios share. */
export const relocationQuerySchema = relocationScenarioFieldsSchema.extend({
  salaryProfileId: zId.nullable().default(null),
});

/** A year adjustment as the save takes it: a typed amount of $0 or more, and a Budget Profile
 *  only with its column. */
const savedYearAdjustmentSchema = yearAdjustmentSchema
  .extend({ monthlyExpenses: zCentsNumber.min(0), profileId: zId.optional() })
  .refine((a) => !a.profileId || a.budgetColumn != null);

/** relocation_scenarios.params as the save request sends it: every field named, row ids only, no
 *  amount below $0. */
export const relocationScenarioParamsSchema =
  relocationScenarioFieldsSchema.extend({
    currentProfileId: zId,
    relocationProfileId: zId,
    currentExpenseOverride: zCentsNumber.min(0).nullable(),
    relocationExpenseOverride: zCentsNumber.min(0).nullable(),
    yearAdjustments: z.array(savedYearAdjustmentSchema),
    largePurchases: z.array(largePurchaseSchema),
    currentContributionProfileId: zId.nullable(),
    relocationContributionProfileId: zId.nullable(),
  });
