/** A Salary Profile entry as a save writes it: each number bounded, each
 *  dollar amount in whole cents. Stored entries keep `salaryEntrySchema`,
 *  so one an older version wrote still reads. */
import { z } from "zod/v4";
import { zCentsNumber, zId, zMoneyNumber, zYear } from "@/lib/utils/zod-fields";
import { extraPaycheckRoutingSchema, salaryEntrySchema } from "./json-schemas";

/** Ceilings that refuse nonsense, not a plan: a bonus of 1000% of salary,
 *  a multiplier of 100, and one pay period a day. */
const BONUS_PERCENT_MAX = 10;
const BONUS_MULTIPLIER_MAX = 100;
const PERIODS_PER_MONTH_MAX = 31;

/** A year's extra-paycheck growth: a percent (-100% to 1000%, not rounded)
 *  or a dollar amount in whole cents. */
export const yearlyGrowthWriteSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("pct"),
    value: z.number().min(-100).max(1000),
  }),
  z.strictObject({ type: z.literal("dollar"), value: zCentsNumber }),
]);

const { rules, overrides } = extraPaycheckRoutingSchema.shape;
const splitsWrite = z.array(
  rules.element.shape.splits.element.extend({
    goalId: zId,
    pct: z.number().min(0).max(100),
  }),
);

/** An entry's extra-paycheck routing as a save writes it. */
const extraPaycheckRoutingWriteSchema = extraPaycheckRoutingSchema.extend({
  rules: z.array(rules.element.extend({ splits: splitsWrite })),
  overrides: z
    .array(overrides.unwrap().element.extend({ splits: splitsWrite }))
    .optional(),
  baseNetPayPerCheck: zMoneyNumber.optional(),
  baseYear: zYear.optional(),
  yearlyGrowth: z.record(z.string(), yearlyGrowthWriteSchema).optional(),
});

/** A set bonus as a save sends it: an amount alone (the save dates it with the household's
 *  year, `datedSetBonus`) or an amount with the year it is set for. */
const setBonusWriteSchema = z
  .union([
    zCentsNumber.min(0),
    z.strictObject({ amount: zCentsNumber.min(0), year: zYear }),
  ])
  .nullable();

/** One job's entry as a save sends it (its set bonus an amount, or an amount and year). */
export type SalaryEntryWrite = z.input<typeof salaryEntryWriteSchema>;

/** One job's entry as a save writes it. */
export const salaryEntryWriteSchema = salaryEntrySchema.extend({
  salary: zCentsNumber.min(0),
  bonusPercent: z.number().min(0).max(BONUS_PERCENT_MAX),
  bonusMultiplier: z.number().min(0).max(BONUS_MULTIPLIER_MAX),
  bonusOverride: setBonusWriteSchema,
  budgetPeriodsPerMonth: z
    .number()
    .positive()
    .max(PERIODS_PER_MONTH_MAX)
    .nullable(),
  additionalFedWithholding: zCentsNumber.min(0),
  extraPaycheckRouting: extraPaycheckRoutingWriteSchema.nullable(),
  otherEarnings: z
    .record(z.string().regex(/^\d+$/), zCentsNumber.min(0))
    .optional(),
});
