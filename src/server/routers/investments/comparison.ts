/**
 * Your investments next to market indexes, at yearly resolution
 * (portfolioProcedure — balances and returns).
 */
import { z } from "zod/v4";
import { zYear } from "@/lib/utils/zod-fields";
import { asc, eq, inArray } from "drizzle-orm";
import { createTRPCRouter, portfolioProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import {
  BENCHMARKS,
  BUCKET_INDEX_PROXIES,
  resolveBenchmark,
} from "@/lib/config/benchmarks";
import { householdRetirementYear } from "@/server/services/profiles/retirement-year";
import {
  firstRealYear,
  runBenchmark,
  windowReturn,
  yearlyResultsFrom,
  yearlyReturn,
  yourWindowMonths,
  type MonthlyPrices,
  type YearlyResult,
} from "@/lib/pure/investments/benchmark-yearly";
import { getBenchmarkMonthlyPrices } from "@/server/services/investments/market-prices";
import {
  COMPOSITION_BUCKET_VALUES,
  type CompositionBucket,
} from "@/lib/config/enum-values";
import { SIMULATION_PRESET_KEYS } from "@/lib/constants";
import {
  yearReturnRanges,
  type YearReturnRangesMissing,
} from "@/lib/pure/simulation/year-return-range";
import { buildSimulationInputs } from "@/server/services/simulation/mc-inputs";
import { effectiveFacts } from "@/lib/pure/investments/fund-facts";
import {
  dailyWeightsByAccount,
  dailyWeightsByHolder,
} from "@/lib/pure/investments/holding-periods";
import {
  accountValuesByYear,
  matchedMixDescription,
  matchedMixLevels,
  matchedMixRun,
} from "@/lib/pure/contributions/matched-mix";
import { toNumber } from "@/lib/utils/numbers";
import { toFactRows } from "@/server/data/fund-facts";
import {
  loadDailyPositions,
  loadEnteredPeriods,
  loadHoldingSplits,
} from "@/server/data/investments";
import type { Db } from "@/lib/db";
import { calendarYear } from "@/lib/utils/date";

/** Label of the matched-mix entry (key "matched_mix"). */
const MATCHED_MIX_LABEL = "Your mix, in index funds";

/**
 * Your own fund weights priced with one index fund per class via simulateIndex, for years
 * fully covered from January; null with no holding history.
 */
async function matchedMixBenchmark(
  db: Db,
  rows: readonly (typeof schema.accountPerformance.$inferSelect)[],
  years: readonly YearlyResult[],
  today: string,
) {
  const [{ positions }, entered] = await Promise.all([
    // From the month before the first year — enough for every month's weights.
    loadDailyPositions(db, `${years[0]!.year - 1}-12-01`),
    loadEnteredPeriods(db),
  ]);
  if (positions.length === 0 && entered.length === 0) return null;
  const { splits, parts } = await loadHoldingSplits(db, entered);
  const accountValues = accountValuesByYear(
    rows.map((r) => ({
      year: r.year,
      performanceAccountId: r.performanceAccountId,
      beginningBalance: toNumber(r.beginningBalance),
    })),
  );
  const observedDaily = dailyWeightsByAccount(positions);
  const ids = [
    ...new Set([
      ...positions.map((p) => p.securityId),
      ...entered.flatMap((p) => Object.keys(p.weights).map(Number)),
    ]),
  ];
  const factRows = ids.length
    ? await db
        .select()
        .from(schema.securityFacts)
        .where(inArray(schema.securityFacts.securityId, ids))
    : [];
  const facts = new Map(
    ids.map((id) => [
      id,
      effectiveFacts(
        toFactRows(factRows.filter((f) => f.securityId === id)),
        today,
      ),
    ]),
  );
  const fromYear = years[0]!.year;
  const proxyPrices = Object.fromEntries(
    await Promise.all(
      COMPOSITION_BUCKET_VALUES.map(async (b) => {
        const proxy = BUCKET_INDEX_PROXIES[b];
        return [
          b,
          proxy
            ? await getBenchmarkMonthlyPrices(db, proxy.ticker, fromYear)
            : null,
        ];
      }),
    ),
  ) as Record<CompositionBucket, MonthlyPrices | null>;
  const levels = matchedMixLevels({
    years: years.map((y) => y.year),
    accountValues,
    periods: entered,
    observedDaily,
    splits,
    observedDailyByPart: dailyWeightsByHolder(positions),
    partSnapshots: new Map(
      [...parts].map(([id, p]) => [id, p.snapshots] as const),
    ),
    facts,
    proxyPrices,
  });
  return {
    key: "matched_mix",
    label: MATCHED_MIX_LABEL,
    ticker: "",
    description: matchedMixDescription(levels.excludedShare),
    ...matchedMixRun(years, levels),
  };
}

export const investmentComparisonRouter = createTRPCRouter({
  /** The range of one year's return the Simulation expects for each year,
   *  at the primary person's age that year on the chosen preset's glide path —
   *  today's assumptions, not what was known then. */
  computeYearReturnRanges: portfolioProcedure
    .input(
      z.object({
        preset: z.enum(SIMULATION_PRESET_KEYS),
        years: z.array(zYear).max(100),
      }),
    )
    .query(async ({ ctx, input }) => {
      const [simulation, [person]] = await Promise.all([
        buildSimulationInputs(ctx.db, input.preset),
        ctx.db
          .select({ dob: schema.people.dateOfBirth })
          .from(schema.people)
          .where(eq(schema.people.isPrimaryUser, true))
          .limit(1),
      ]);
      const none = (notConfigured: YearReturnRangesMissing) => ({
        presetLabel: null,
        ranges: [],
        notConfigured,
      });
      if (simulation.notConfigured) return none(simulation.notConfigured);
      if (!simulation.preset) return none("no_presets");
      if (!person) return none("no_primary_person");
      const birthYear = calendarYear(person.dob);
      const ranges = yearReturnRanges({
        ages: input.years.map((y) => y - birthYear),
        assetClasses: simulation.mcAssetClasses,
        correlations: simulation.mcCorrelations,
        glidePath: simulation.mcGlidePath,
        clampMin: simulation.preset.returnClampMin,
        clampMax: simulation.preset.returnClampMax,
      });
      return {
        presetLabel: simulation.preset.label,
        ranges: ranges.map((r) => ({
          year: r.age + birthYear,
          low: r.low,
          high: r.high,
        })),
        notConfigured: null,
      };
    }),
  /** Yearly results and the same money in each benchmark, from `fromYear` (default: first year with real gains). */
  computeComparison: portfolioProcedure
    .input(z.object({ fromYear: zYear.optional() }))
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db
        .select()
        .from(schema.accountPerformance)
        .orderBy(asc(schema.accountPerformance.id));
      const allYears = yearlyResultsFrom(
        rows.map((r) => ({
          year: r.year,
          beginningBalance: toNumber(r.beginningBalance),
          totalContributions: toNumber(r.totalContributions),
          rollovers: toNumber(r.rollovers),
          distributions: toNumber(r.distributions),
          fees: toNumber(r.fees),
          yearlyGainLoss: toNumber(r.yearlyGainLoss),
          endingBalance: toNumber(r.endingBalance),
        })),
      );
      const defaultFrom = firstRealYear(allYears);
      const fromYear = input.fromYear ?? defaultFrom;
      const years = allYears.filter(
        (y) => fromYear !== null && y.year >= fromYear,
      );
      const currentYear = ctx.scope.asOf.getFullYear();

      const retirementYear = await householdRetirementYear(
        ctx.db,
        ctx.scope.asOf,
      );
      const benchmarks = await Promise.all(
        BENCHMARKS.map(async (def) => {
          const b = resolveBenchmark(def, retirementYear) ?? {
            key: def.key,
            label: def.label,
            ticker: "",
            description: def.description,
          };
          const prices =
            years.length > 0 && b.ticker
              ? await getBenchmarkMonthlyPrices(
                  ctx.db,
                  b.ticker,
                  years[0]!.year,
                )
              : null;
          return {
            key: b.key,
            label: b.label,
            ticker: b.ticker,
            description: b.description,
            ...runBenchmark(years, prices),
          };
        }),
      );

      const matched =
        years.length > 0
          ? await matchedMixBenchmark(ctx.db, rows, years, ctx.scope.today)
          : null;
      if (matched) benchmarks.push(matched);

      // Your window return over the same months the indexes cover.
      const yourMonths = yourWindowMonths(
        years,
        benchmarks.map((b) => b.years),
        new Date(), // after the fetch
      );

      return {
        fromYear,
        defaultFromYear: defaultFrom,
        availableYears: allYears.map((y) => y.year),
        years: years.map((y) => ({
          ...y,
          returnPct: yearlyReturn(y),
          partial: y.year === currentYear,
        })),
        yourWindow: windowReturn(years, years.at(-1)?.end ?? 0, yourMonths),
        benchmarks,
        pricesConnected: benchmarks.some((b) => b.available),
        // A verdict needs known holdings over at least 3 years (methodology
        // rule); until holding periods exist this is always a rough comparison.
        verdictAvailable: false,
      };
    }),
});
