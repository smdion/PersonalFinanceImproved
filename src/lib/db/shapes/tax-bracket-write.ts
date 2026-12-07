/** The tax tables as a save writes them: dollar figures 0 or more, within a
 *  money column and in whole cents, rates from 0 to 1. Stored rows keep their
 *  read schemas; a negative withholding row stored before reads as 0%. */
import { z } from "zod/v4";
import { zCentsNumber } from "@/lib/utils/zod-fields";
import { irmaaPartsSplitSurcharge } from "@/lib/config/irmaa-tables";
import {
  fplByHouseholdAmountsSchema,
  irmaaBracketsSchema,
  ltcgBracketsSchema,
} from "./json-schemas";

const atLeastZero = (field: string) =>
  `A withholding table's ${field} can't be below 0.`;
const dollars = zCentsNumber.min(0);
const rate = z.number().min(0).max(1);

/** tax_brackets.brackets as saved. */
export const taxBracketsWriteSchema = z.array(
  z.object({
    threshold: zCentsNumber.min(0, atLeastZero("threshold")),
    baseWithholding: zCentsNumber.min(0, atLeastZero("base withholding")),
    rate: z.number().min(0, atLeastZero("rate")).max(1),
  }),
);

/** ltcg_brackets.brackets as saved, then checked as the read schema checks
 *  them (one open top, thresholds and rates that never go down). */
export const ltcgBracketsWriteSchema = z
  .array(z.object({ threshold: dollars.nullable(), rate }))
  .pipe(ltcgBracketsSchema);

/** irmaa_brackets.brackets as saved, then checked as the read schema checks them. A row keeps
 *  its Part B/Part D split only while the parts still sum to its surcharge (an edited
 *  surcharge drops it), so an unchanged save stores the row as it was. */
export const irmaaBracketsWriteSchema = z
  .array(
    z
      .object({
        magiThreshold: dollars,
        annualSurcharge: dollars,
        partB: dollars.optional(),
        partD: dollars.optional(),
      })
      .transform(({ partB, partD, ...row }) =>
        irmaaPartsSplitSurcharge(partB, partD, row.annualSurcharge)
          ? { ...row, partB, partD }
          : row,
      ),
  )
  .pipe(irmaaBracketsSchema);

/** fpl_by_household.amounts as saved: every household size's dollars. */
export const fplByHouseholdAmountsWriteSchema =
  fplByHouseholdAmountsSchema.extend({
    "1": dollars,
    "2": dollars,
    "3": dollars,
    "4": dollars,
    "5": dollars,
    "6": dollars,
    "7": dollars,
    "8": dollars,
  });
