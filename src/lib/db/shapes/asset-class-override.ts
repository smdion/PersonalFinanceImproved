/** One asset class's return and volatility override, as the Simulation
 *  takes it and as a save stores it: a mean from -10% to 30% a year and a
 *  spread from 0 to 50%, each a fraction. */
import { z } from "zod/v4";
import { zId } from "@/lib/utils/zod-fields";

export const assetClassOverrideSchema = z.object({
  id: zId,
  meanReturn: z.number().min(-0.1).max(0.3).optional(),
  stdDev: z.number().min(0).max(0.5).optional(),
});
