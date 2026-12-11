// The dashboard tile's read of the last Simulation: only what it shows (the
// full result is 367 KB). Calls computeSimulation with peekOnly (a cache read,
// never trials), at the preset the Retirement page runs unless one is sent.
import { z } from "zod/v4";
import type { inferRouterInputs } from "@trpc/server";
import {
  createCallerFactory,
  createTRPCRouter,
  internalCtx,
  protectedProcedure,
} from "../../trpc";
import { simulationDollars } from "@/lib/pure/simulation/dollars";
import { loadSavedPresetKey } from "@/server/services/simulation/simulation-preset";
import { monteCarloRouter } from "./monte-carlo";

type ProjectionInput = inferRouterInputs<
  typeof monteCarloRouter
>["computeSimulation"];
/** The full query's input, less what a peek decides for itself. */
type PeekInput = Omit<ProjectionInput, "peekOnly" | "forceRefresh" | "runId">;

const callMonteCarlo = createCallerFactory(monteCarloRouter);

export const monteCarloPeekRouter = createTRPCRouter({
  /** The cached Simulation's success rate, today's bands and run time. */
  getSimulationSummary: protectedProcedure
    // Checked by computeSimulation's own input schema below.
    .input(z.custom<PeekInput>((v) => typeof v === "object" && v !== null))
    .query(async ({ ctx, input }) => {
      const full = await callMonteCarlo(internalCtx(ctx)).computeSimulation({
        ...input,
        preset: input.preset ?? (await loadSavedPresetKey(ctx.db)),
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
