/** A budget item amount's key, and the What-If amounts as
 *  budget.duplicateProfile bakes them into its copy: each amount a money
 *  column's, in whole cents. */
import { z } from "zod/v4";
import { zCentsNumber } from "@/lib/utils/zod-fields";

export const zItemAmountKey = z.object({
  itemId: z.number().int(),
  colIndex: z.number().int(),
});

export const zItemAmountWriteFields = z
  .array(zItemAmountKey.extend({ amount: zCentsNumber }))
  .optional();
