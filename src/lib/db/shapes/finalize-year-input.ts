/** finalizeYear's input: each account-type category's reviewed figures. The
 *  server derives a rollup (Portfolio, Retirement), so a sent one is refused. */
import { z } from "zod/v4";
import { zYear } from "@/lib/utils/zod-fields";
import {
  isRollupCategory,
  PERF_CATEGORY_DISPLAY_ORDER,
} from "@/lib/config/display-labels";

export const ROLLUP_SENT =
  "A rollup (Portfolio, Retirement) adds up the account categories, so it can't be sent: send each category's figures.";

export const finalizeYearInput = z.object({
  year: zYear,
  overrides: z
    .array(
      z.object({
        category: z
          .enum(PERF_CATEGORY_DISPLAY_ORDER)
          .refine((c) => !isRollupCategory(c), {
            message: ROLLUP_SENT,
          }),
        beginningBalance: z.string(),
        totalContributions: z.string(),
        yearlyGainLoss: z.string(),
        endingBalance: z.string(),
        employerContributions: z.string(),
        distributions: z.string(),
        fees: z.string(),
        rollovers: z.string().default("0"),
        lifetimeGains: z.string(),
        lifetimeContributions: z.string(),
        lifetimeMatch: z.string(),
      }),
    )
    .optional(),
});
