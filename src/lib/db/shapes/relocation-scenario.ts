/**
 * relocation_scenarios.params: one field schema for what a stored scenario holds, which both
 * Relocation queries take, and the save's narrower one. Only the save refuses; a query names what
 * it can't spend or reads differently (readTypedAmounts, resolveYearAdjustments, readLargePurchases).
 */
import { z } from "zod/v4";
import { zCentsNumber, zId, zInt4, zYear } from "@/lib/utils/zod-fields";
import { withGroupedBudget } from "./year-adjustment-budget-entry";

/** A Relocation year adjustment as stored and as both queries take it; a profile id naming no
 *  profile (0 included) reads as a gone profile, and a null column as none named. */
const yearAdjustmentFields = z.object({
  year: zYear,
  monthlyExpenses: zCentsNumber,
  budget: z
    .object({ profileId: zInt4, column: zInt4.min(0).nullable() })
    .optional(),
  notes: z.string().optional(),
});

/** A year adjustment as a page opened before the upgrade sends it: profile and column as two keys. */
type PairedYearAdjustment = Omit<
  z.input<typeof yearAdjustmentFields>,
  "budget"
> & { profileId: number; budgetColumn?: number };

/** Either shape, read as the tag stores it. */
const grouped = (
  entry: z.input<typeof yearAdjustmentFields> | PairedYearAdjustment,
) => withGroupedBudget(entry);

export const yearAdjustmentSchema = z.preprocess(grouped, yearAdjustmentFields);

/** A Relocation large purchase as stored and as both queries take it; a field outside what the
 *  save takes reads leniently, with a note (readLargePurchases). */
const largePurchaseSchema = z.object({
  name: z.string(),
  purchasePrice: zCentsNumber,
  downPaymentPercent: z.number().optional(),
  loanRate: z.number().optional(),
  loanTermYears: z.number().optional(),
  ongoingMonthlyCost: zCentsNumber.optional(),
  saleProceeds: zCentsNumber.optional(),
  purchaseYear: zYear,
});

/** A large purchase as the save takes it: amounts of $0 or more, rates from 0 to 1, and a term
 *  of whole years from 0 to 50. */
const savedLargePurchaseSchema = largePurchaseSchema.extend({
  purchasePrice: zCentsNumber.min(0),
  downPaymentPercent: z.number().min(0).max(1).optional(),
  loanRate: z.number().min(0).max(1).optional(),
  loanTermYears: z.number().int().min(0).max(50).optional(),
  ongoingMonthlyCost: zCentsNumber.min(0).optional(),
  saleProceeds: zCentsNumber.min(0).optional(),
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
const savedYearAdjustmentSchema = z.preprocess(
  grouped,
  yearAdjustmentFields.extend({
    monthlyExpenses: zCentsNumber.min(0),
    budget: z.object({ profileId: zId, column: zInt4.min(0) }).optional(),
  }),
);

/** relocation_scenarios.params as the save request sends it: every field named, row ids only, no
 *  amount below $0. */
export const relocationScenarioParamsSchema =
  relocationScenarioFieldsSchema.extend({
    currentProfileId: zId,
    relocationProfileId: zId,
    currentExpenseOverride: zCentsNumber.min(0).nullable(),
    relocationExpenseOverride: zCentsNumber.min(0).nullable(),
    yearAdjustments: z.array(savedYearAdjustmentSchema),
    largePurchases: z.array(savedLargePurchaseSchema),
    currentContributionProfileId: zId.nullable(),
    relocationContributionProfileId: zId.nullable(),
  });
