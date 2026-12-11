import type { z } from "zod/v4";
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import type { SimulationPresetKey } from "@/lib/constants";
import type { ProfileSelection } from "@/lib/pure/household/profile-selection.schema";
import type {
  decumulationDefaultsInputSchema,
  decumulationOverrideArraySchema,
} from "@/lib/pure/engine/types";
import type { accumulationOverrideArraySchema } from "@/server/services/projection/projection-run";
import {
  loadSimulationPreset,
  presetAssetClasses,
  loadSavedAssetOverrides,
} from "@/server/services/simulation/simulation-preset";
import { TRPCError } from "@trpc/server";
import {
  calculateMonteCarlo,
  simulationNotConfigured,
} from "@/lib/pure/simulation/monte-carlo";
import { runMonteCarloOffThread } from "@/server/services/simulation/monte-carlo-worker-client";
import {
  blendedReturnStats,
  buildCorrelationMatrix,
  interpolateAllocations,
} from "@/lib/pure/simulation/random";
import { simulationEngineInput } from "./simulation-engine-input";
import { retirementSpendingGrowth } from "@/lib/pure/engine";
import { toNumber } from "@/lib/utils/numbers";
import { sumBy } from "@/lib/utils/math";
import { toSimpleTaxMode } from "@/lib/pure/tax/simple-tax-mode";
import {
  prepareEngineInput,
  prepareProjectionRun,
} from "@/server/services/projection/projection-run";
import { resolveInflationRisk } from "@/lib/pure/simulation/inflation-risk";
import { clampInflationRate } from "@/lib/pure/simulation/inflation-rate";
import { buildSimulationInputs } from "@/server/services/simulation/mc-inputs";
import {
  hashEngineInput,
  readProjectionCache,
  writeProjectionCache,
  generateSeed,
} from "@/server/services/projection/projection-cache";
import { writeStamp } from "@/lib/utils/clock";

export async function computeMonteCarloProjection(
  ctx: { db: Db; scope: RequestScope },
  input: {
    numTrials: number;
    seed?: number;
    preset: SimulationPresetKey;
    taxMode: "simple" | "advanced";
    selection?: ProfileSelection;
    assetClassOverrides?: {
      id: number;
      meanReturn?: number;
      stdDev?: number;
    }[];
    decumulationDefaults: z.output<typeof decumulationDefaultsInputSchema>;
    accumulationOverrides?: z.output<typeof accumulationOverrideArraySchema>;
    decumulationOverrides?: z.output<typeof decumulationOverrideArraySchema>;
    inflationRisk?: { stdDev: number };
    snapshotId?: number;
    rateSeededDecumulationYear1?: boolean;
    forceRefresh?: boolean;
    peekOnly?: boolean;
    runId?: string;
  },
) {
  // Fetch shared data + MC-specific tables + saved overrides in parallel
  const [
    { profiles, payload },
    {
      mcAssetClasses: baseSimulationAssetClasses,
      mcCorrelations,
      savedInflationOverrides,
    },
    savedAssetOverrides,
  ] = await Promise.all([
    prepareProjectionRun(ctx, {
      selection: input.selection,
      snapshotId: input.snapshotId,
    }),
    buildSimulationInputs(ctx.db),
    loadSavedAssetOverrides(ctx.db),
  ]);

  // No return rate: the projection card says so.
  if (!payload || payload.notConfigured)
    return {
      result: null,
      savedOverrides: {
        assetClassOverrides: savedAssetOverrides,
        inflationOverrides: savedInflationOverrides,
      },
    };

  const {
    settings,
    bracketData: _bracketData,
    age,
    planRetirementAge,
    planEndAge,
    totalCompensation,
    selectedScenario: _selectedScenario,
    annualExpensesVal,
  } = payload;

  // Build the full engine input — mirrors getProjection so MC respects the same overrides.
  // Note: Coast FIRE scenario rendering goes through computeCoastFireSimulation (which returns
  // its final-probe mcResult for the chart), NOT this procedure with a coast flag.
  const engineInput = {
    ...(await prepareEngineInput(ctx.db, payload, input)),
    rateSeededDecumulationYear1: input.rateSeededDecumulationYear1,
  };

  const retirementBuckets = payload.simpleTaxMode.retirementBuckets;

  // Simple tax mode: retirement money only, as one tax-free pot (cFIREsim-comparable).
  const simInput =
    input.taxMode === "simple"
      ? toSimpleTaxMode(engineInput, payload.simpleTaxMode)
      : engineInput;

  // ----- What this run's preset means (services/simulation/simulation-preset.ts) -----
  const preset = await loadSimulationPreset(ctx.db, input.preset);

  // Validate asset class override IDs match DB
  if (input.assetClassOverrides) {
    const activeIds = new Set(baseSimulationAssetClasses.map((ac) => ac.id));
    for (const override of input.assetClassOverrides) {
      if (!activeIds.has(override.id)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "One of the asset classes you changed is no longer active — reload and try again.",
        });
      }
    }
  }

  const mcAssetClasses = presetAssetClasses(
    baseSimulationAssetClasses,
    preset,
    input.assetClassOverrides,
  );
  const mcGlidePath = preset.glidePath;
  // Nothing to draw returns from: say so rather than run on 0%.
  const notConfigured = simulationNotConfigured(
    preset,
    mcAssetClasses,
    mcGlidePath,
    mcCorrelations,
  );
  if (notConfigured)
    return {
      result: null,
      notConfigured,
      savedOverrides: {
        assetClassOverrides: savedAssetOverrides,
        inflationOverrides: savedInflationOverrides,
      },
    };

  const effectiveInflationRisk = resolveInflationRisk({
    ui: input.inflationRisk,
    saved: savedInflationOverrides,
    presetStdDev: preset.inflationStdDev,
  });

  const { returnClampMin, returnClampMax } = preset;

  // The fixed-return line compounds at the mix's median rate (portfolioMedianRate), so
  // it tracks the trials' median; the trials compound on their own.
  // simInput's ages are the household's in either tax mode.
  const mcEngineInput = await simulationEngineInput(
    ctx.db,
    simInput,
    mcGlidePath,
    mcAssetClasses,
    mcCorrelations,
  );

  // Cache key covers every trial input plus an explicit client seed's value, so
  // identical explicit-seed requests hit cache and an unseeded request reuses the
  // seed the cache already minted.
  const simulationInputHash = hashEngineInput("monteCarlo", {
    mcEngineInput,
    numTrials: input.numTrials,
    mcAssetClasses,
    mcCorrelations,
    mcGlidePath,
    inflationRisk: effectiveInflationRisk,
    returnClampMin,
    returnClampMax,
    explicitSeed: input.seed ?? null,
  });
  // peekOnly always reads the cache, even with forceRefresh: it promises never to
  // run trials, so it wins over the contradictory force flag.
  const simulationCached =
    input.forceRefresh && !input.peekOnly
      ? null
      : await readProjectionCache<ReturnType<typeof calculateMonteCarlo>>(
          ctx.db,
          simulationInputHash,
        );

  let result: ReturnType<typeof calculateMonteCarlo> | null;
  let usedSeed: number | null;
  let computedAt: Date | null;
  if (simulationCached) {
    result = simulationCached.result;
    usedSeed = simulationCached.seed ?? input.seed ?? generateSeed();
    computedAt = simulationCached.computedAt;
  } else if (input.peekOnly) {
    // Cache-read-only path for dashboard tiles: never runs the expensive
    // trials, just reports whether a recent run already exists.
    result = null;
    usedSeed = null;
    computedAt = null;
  } else {
    usedSeed = input.seed ?? generateSeed();
    result = await runMonteCarloOffThread(
      {
        engineInput: mcEngineInput,
        numTrials: input.numTrials,
        seed: usedSeed,
        assetClasses: mcAssetClasses,
        correlations: mcCorrelations,
        glidePath: mcGlidePath,
        inflationRisk: effectiveInflationRisk,
        returnClampMin,
        returnClampMax,
      },
      { priority: "page", runId: input.runId },
    );
    computedAt = writeStamp();
    await writeProjectionCache(ctx.db, simulationInputHash, result, usedSeed);
  }

  // Today's mix, and the return and volatility a trial draws at today's age (a configured
  // run has asset classes and a glide path, so blendedReturnStats isn't null).
  const currentAllocation = interpolateAllocations(mcGlidePath, age);
  const shown = blendedReturnStats(
    mcAssetClasses,
    buildCorrelationMatrix(mcAssetClasses, mcCorrelations),
    mcGlidePath,
    age,
  )!;

  // Build DB (raw) asset class values for comparison
  const dbAssetClasses = baseSimulationAssetClasses.map((ac) => ({
    id: ac.id,
    name: ac.name,
    meanReturn: ac.meanReturn,
    stdDev: ac.stdDev,
  }));

  return {
    result,
    simulationInputs: {
      seed: usedSeed,
      computedAt: computedAt?.toISOString() ?? null,
      currentAge: age,
      retirementAge: planRetirementAge,
      endAge: planEndAge,
      // Retirement money only: what the simulation's answers count.
      startingBalance:
        retirementBuckets.preTax +
        retirementBuckets.taxFree +
        retirementBuckets.hsa +
        retirementBuckets.afterTax,
      annualContributions:
        sumBy(
          Object.values(payload.simpleTaxMode.defaults.baseYearContributions),
          (v) => v,
        ) +
        sumBy(
          Object.values(payload.simpleTaxMode.defaults.baseYearEmployerMatch),
          (v) => v,
        ),
      annualExpenses: annualExpensesVal,
      // The rates, held as the engine holds them, that trials vary around (inflation risk is the spread).
      inflationRate: clampInflationRate(mcEngineInput.inflationRate),
      postRetirementInflationRate: retirementSpendingGrowth(mcEngineInput),
      salary: totalCompensation,
      assetClasses: mcAssetClasses,
      dbAssetClasses,
      currentAllocation: currentAllocation,
      glidePathAges: mcGlidePath.map((gp) => gp.age),
      glidePath: mcGlidePath,
      preset: input.preset,
      presetLabel: preset.label,
      presetDescription:
        preset.description ?? "Raw DB values — no preset adjustments applied",
      blendedReturn: shown.expectedReturn,
      blendedVol: shown.volatility,
      inflationRisk: effectiveInflationRisk,
      withdrawalRate: toNumber(settings.withdrawalRate),
      withdrawalStrategy: settings.withdrawalStrategy,
      decumulationExpenseOverride: payload.retirementBudget.annualExpenses,
      accumulationExpenseOverride: profiles.accumulationExpenseOverride,
      taxMode: input.taxMode,
      hasAssetClassOverrides:
        savedAssetOverrides.length > 0 ||
        (input.assetClassOverrides?.length ?? 0) > 0,
      correlations: mcCorrelations,
      returnClampMin,
      returnClampMax,
      returnMultiplier: preset.returnMultiplier,
      volMultiplier: preset.volMultiplier,
    },
    savedOverrides: {
      assetClassOverrides: savedAssetOverrides,
      inflationOverrides: savedInflationOverrides,
    },
  };
}
