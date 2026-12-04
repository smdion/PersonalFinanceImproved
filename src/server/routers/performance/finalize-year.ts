import { performanceProcedure } from "../../trpc";
import { finalizeYearInput } from "@/lib/db/shapes/finalize-year-input";
import { finalizePerformanceYear } from "@/server/services/performance/finalize-year";

export const finalizeYearProcedures = {
  /** Finalize a year's account and annual performance rows, then create next
   *  year's rows for active accounts. */
  finalizeYear: performanceProcedure
    .input(finalizeYearInput)
    .mutation(({ ctx, input }) => finalizePerformanceYear(ctx, input)),
};
