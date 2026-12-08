/** A budget item amount's key, and the What-If amounts as
 *  budget.duplicateProfile bakes them into its copy: each amount a money
 *  column's, in whole cents. */
import { z } from "zod/v4";
import { zCentsNumber, zId, zInt4 } from "@/lib/utils/zod-fields";

export const zItemAmountKey = z.object({
  itemId: z.number().int(),
  colIndex: z.number().int(),
});

/** A request's amounts keep their key inside an integer column's range;
 *  the stored What-If layer reads zItemAmountKey, which keeps what an older
 *  version wrote. */
export const zItemAmountWriteFields = z
  .array(
    zItemAmountKey.extend({
      itemId: zId,
      colIndex: zInt4,
      amount: zCentsNumber,
    }),
  )
  .optional();
