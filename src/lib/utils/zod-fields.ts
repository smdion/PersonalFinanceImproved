// Zod fields shared across routers and JSONB active-field schemas. Server
// code only: a client component that imports this file bundles Zod.
import { z } from "zod/v4";
import { isCalendarDate } from "./date";
import { roundToCents } from "./math";

/** A string holding a finite number: never "", "NaN" or "Infinity". */
export const zDecimal = z
  .string()
  .refine((v) => v.trim() !== "" && Number.isFinite(Number(v)), {
    message: "Must be a valid number",
  });

/** A share stored as a fraction (0.06 is 6%) lies between 0 and 1. */
export const isFraction = (n: number) => n >= 0 && n <= 1;

/** A decimal string holding a fraction, never a whole-number percent. */
export const zFraction = zDecimal.refine((v) => isFraction(Number(v)), {
  message: "Must be a fraction between 0 and 1 (0.06 for 6%)",
});

/** The largest dollar figure a money column holds (decimal(14,2)). */
const MONEY_LIMIT = 999_999_999_999.99;

/** A dollar amount a request sends as a number: finite and within what a
 *  money column holds, so nothing past it reaches a JSON column unchecked.
 *  For router inputs, never for stored JSON. */
export const zMoneyNumber = z.number().min(-MONEY_LIMIT).max(MONEY_LIMIT);

/** zMoneyNumber rounded to whole cents, as a money column stores it: for a
 *  dollar amount a save writes into a JSON column. Never for a percent. */
export const zCentsNumber = zMoneyNumber.overwrite(roundToCents);

/** A dollar amount a request sends as a decimal string for a figure that
 *  can't be below zero (a balance, a basis), within what a money column
 *  holds. For router inputs, never for stored JSON. */
export const zNonNegativeDecimal = zDecimal
  .refine((v) => Number(v) >= 0, { message: "Must be zero or more" })
  .refine((v) => Number(v) <= MONEY_LIMIT, {
    message: "Too large for a dollar amount",
  });

/** A row id a request names: a whole number from 1 to the largest an
 *  integer column holds (PostgreSQL int4). */
export const zId = z.number().int().positive().max(2_147_483_647);

/** A whole number a request names that is not a row id (an order, an index,
 *  a count): within what an integer column holds (PostgreSQL int4). */
export const zInt4 = z.number().int().min(-2_147_483_648).max(2_147_483_647);

/** A calendar year a request may name, 1900–2100: one range for every
 *  year field. For router inputs, never for stored JSON. */
export const zYear = z.number().int().min(1900).max(2100);

/** A `YYYY-MM-DD` request field naming a real day in a zYear year. For
 *  router inputs, never for stored JSON (its parsers keep their own
 *  check, so a stored value an older version accepted still reads). */
export const zCalendarDate = z.string().refine(isCalendarDate, {
  message: "Must be a real date, YYYY-MM-DD, between 1900 and 2100",
});

/** A `YYYY-MM` request month (a real month in a zYear year). */
export const zMonthKey = z
  .string()
  .refine((v) => /^\d{4}-\d{2}$/.test(v) && isCalendarDate(`${v}-01`), {
    message: "Must be a real month, YYYY-MM, between 1900 and 2100",
  });

/** Create's shape with each defaulted field in K made optional, its default unwrapped. */
type UpdateShape<S extends z.ZodRawShape, K extends keyof S> = {
  [P in keyof S]: P extends K
    ? S[P] extends z.ZodDefault<infer T>
      ? z.ZodOptional<T>
      : S[P]
    : S[P];
};

/**
 * An update's input: `id` and create's fields, create's defaults unwrapped (all, or those named),
 * so a field an update leaves out keeps the stored value. A default survives `.optional()`.
 */
export function updateInputOf<
  S extends z.ZodRawShape,
  K extends keyof S = keyof S,
>(
  create: z.ZodObject<S>,
  only?: readonly K[],
): z.ZodObject<{ id: typeof zId } & UpdateShape<S, K>>;
export function updateInputOf(
  create: z.ZodObject,
  only?: readonly PropertyKey[],
): object {
  const fields = Object.entries(create.shape).map(([key, field]) => [
    key,
    field instanceof z.ZodDefault && (only === undefined || only.includes(key))
      ? z.optional(field.unwrap())
      : field,
  ]);
  return z.object({ id: zId }).extend(Object.fromEntries(fields));
}
