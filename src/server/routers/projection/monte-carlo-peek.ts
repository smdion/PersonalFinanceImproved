// The dashboard tile's read of the last Simulation: only what it shows (the
// full result is 367 KB). Runs computeSimulation's service with peekOnly (a cache
// read, never trials), at the preset the Retirement page runs unless one is sent.
import { z } from "zod/v4";
import { createTRPCRouter, protectedProcedure } from "../../trpc";
import { SIMULATION_PRESET_KEYS } from "@/lib/constants";
import { simulationDollars } from "@/lib/pure/simulation/dollars";
import { computeMonteCarloProjection } from "@/server/services/simulation/monte-carlo-projection";
import { simulationInputSchema } from "./monte-carlo";

/** The full query's input, less what a peek decides for itself; no preset reads the saved one. */
const peekInputSchema = simulationInputSchema
  .omit({ peekOnly: true, forceRefresh: true, runId: true })
  .extend({ preset: z.enum(SIMULATION_PRESET_KEYS).optional() });

export const monteCarloPeekRouter = createTRPCRouter({
  /** The cached Simulation's success rate, today's bands and run time. */
  getSimulationSummary: protectedProcedure
    .input(peekInputSchema)
    .query(async ({ ctx, input }) => {
      const full = await computeMonteCarloProjection(ctx, {
        ...input,
        peekOnly: true,
      });
      return {
        result: full.result
          ? {
              successRate: full.result.successRate,
              // Today's dollars, from the Simulation's own per-trial deflation.
              todayBands: simulationDollars(
                full.result,
                "real",
              ).percentileBands.map(({ age, year, p25, p50, p75 }) => ({
                age,
                year,
                p25,
                p50,
                p75,
              })),
            }
          : null,
        computedAt: full.simulationInputs?.computedAt ?? null,
      };
    }),
});
