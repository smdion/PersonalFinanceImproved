/**
 * Coast FIRE endpoints: `computeCoastFire` (deterministic binary search for the earliest
 * age stopping contributions still funds expenses) and `computeCoastFireSimulation` (Simulation).
 */
import { z } from "zod/v4";
import {
  createTRPCRouter,
  protectedProcedure,
  expensiveRateLimitMiddleware,
} from "../../trpc";
import { findCoastFireAge } from "@/lib/pure/retirement/coast-fire";
import {
  prepareEngineInput,
  prepareProjectionRun,
  setupNotes,
} from "@/server/services/projection/projection-run";
import {
  accumulationOverrideSchema,
  decumulationOverrideSchema,
} from "./_shared";
import { decumulationDefaultsInputSchema } from "@/lib/pure/engine/types";
import { profileSelectionSchema } from "@/lib/pure/household/profile-selection.schema";
import { zId } from "@/lib/utils/zod-fields";
import { computeCoastFireSimulation } from "@/server/services/projection/coast-fire";

export const coastFireRouter = createTRPCRouter({
  /**
   * Earliest age contributions can stop with the plan still funded through its end:
   * binary search on computeProjection's payload, passing when `assessPlan` passes and
   * first-year spending covers the need (see `findCoastFireAge`).
   */
  computeCoastFire: protectedProcedure
    .input(
      z.strictObject({
        // Mirrors the computeProjection input subset that affects the engine.
        decumulationDefaults: decumulationDefaultsInputSchema,
        accumulationOverrides: accumulationOverrideSchema,
        decumulationOverrides: decumulationOverrideSchema,
        selection: profileSelectionSchema.optional(),
        snapshotId: zId.optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { payload } = await prepareProjectionRun(ctx, {
        selection: input.selection,
        snapshotId: input.snapshotId,
      });
      const none = { result: null, notes: [] };
      if (!payload) return none;
      if (payload.notConfigured)
        return { ...none, notConfigured: payload.notConfigured };

      const engineInput = await prepareEngineInput(ctx.db, payload, input);
      const notes = setupNotes([engineInput], []);

      // Its today's-dollar figures come from the run's own price level.
      return { result: findCoastFireAge(engineInput), notes };
    }),

  /**
   * Earliest age stopping contributions keeps ≥90% Simulation success: binary search with
   * `COMPARISON_SEED` and the default preset, each age run once. Success is assumed to rise with
   * the age (tax cliffs can break that), so the age found can be later than the earliest. Rate-limited.
   */
  computeCoastFireSimulation: protectedProcedure
    .use(expensiveRateLimitMiddleware)
    .input(
      z.strictObject({
        decumulationDefaults: decumulationDefaultsInputSchema,
        accumulationOverrides: accumulationOverrideSchema,
        decumulationOverrides: decumulationOverrideSchema,
        selection: profileSelectionSchema.optional(),
        snapshotId: zId.optional(),
        /** Bypass the projection cache and force a fresh search — the explicit "Re-run" action, not the default query path. */
        forceRefresh: z.boolean().optional(),
        /** Read-only cache peek — never runs the (expensive) binary search, just returns a cache hit or a null result. For cheap dashboard-tile display of "whatever the last real run found." */
        peekOnly: z.boolean().optional(),
        /** Progress-polling key (see `getSimulationProgress`). Probes run one at a time
         *  under the same id, so progress resets to 0 at each probe's start. */
        runId: z.string().optional(),
      }),
    )
    .query(({ ctx, input }) => computeCoastFireSimulation(ctx, input)),
});
