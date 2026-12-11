import { eq, asc } from "drizzle-orm";
import { z } from "zod/v4";
import { zId, zMoneyNumber } from "@/lib/utils/zod-fields";
import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  protectedProcedure,
  savingsProcedure,
} from "../../trpc";
import * as schema from "@/lib/db/schema";
import {
  computeMaxMonthlyFunding,
  deriveBudgetMonthlyTotal,
  fillSavingsPool,
  lockInPercents,
  type CapacityPerson,
  type LockInRefusal,
} from "@/lib/pure/savings/savings-capacity";
import { computePaycheckSummary } from "@/server/services/paycheck/summary";
import { computeBudgetActiveSummary } from "@/server/services/budget/active-summary";
import {
  getResolvedGoalAllocations,
  upsertGoalProfileAllocation,
  resetProfileAllocationsToZero,
} from "@/server/services/savings/savings-allocation";
import { requireBudgetProfile } from "@/server/services/budget/budget-client";
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { NO_INCOME_POOL_REFUSAL } from "@/lib/config/display-labels";
import {
  payProfileSelectionSchema,
  type PayProfileSelection,
} from "@/lib/pure/household/profile-selection.schema";

/**
 * Live savings-capacity pool ((take-home - budgeted) across earners) from the paycheck and
 * budget summaries, for the only two mutations that move a percentage goal's amounts.
 * `profileId` targets a budget profile (default: active). Not computeSavingsSummary's pool.
 */
async function computeLiveMaxMonthlyFunding(
  ctx: { db: Db; scope: RequestScope },
  profileId?: number,
  /** The page's Contribution/Salary Profile ids for the paycheck side, and
   *  its budget summary's selection for the budget side, so the pool
   *  matches its preview. */
  income?: {
    contributionProfileId?: number;
    salaryProfileId?: number;
    selection?: PayProfileSelection;
  },
): Promise<number | null> {
  const paycheckInput = {
    ...(income?.contributionProfileId != null
      ? { contributionProfileId: income.contributionProfileId }
      : {}),
    ...(income?.salaryProfileId != null
      ? { salaryProfileId: income.salaryProfileId }
      : {}),
  };
  const [paycheckData, budgetSummary] = await Promise.all([
    computePaycheckSummary(
      ctx,
      Object.keys(paycheckInput).length > 0 ? paycheckInput : undefined,
    ),
    computeBudgetActiveSummary(ctx, {
      ...(profileId ? { profileId } : {}),
      ...(income?.selection ? { selection: income.selection } : {}),
    }),
  ]);
  const budgetMonthlyTotal = deriveBudgetMonthlyTotal(budgetSummary);
  return budgetMonthlyTotal !== null
    ? computeMaxMonthlyFunding(
        paycheckData.people as CapacityPerson[],
        budgetMonthlyTotal,
      )
    : null;
}

type PoolInput =
  ({ goalId?: number; profileId?: number } & PoolIncome) | undefined;
type PoolIncome = Parameters<typeof computeLiveMaxMonthlyFunding>[2];

/**
 * The target profile's percentage goals (one, or every one) and the live fill of all its
 * active goals. Null with no such goal; refuses when the pool is unknown or not positive.
 */
async function fillLivePool(
  ctx: { db: Db; scope: RequestScope },
  input: PoolInput,
  cant: string,
) {
  const [goals, targetProfile] = await Promise.all([
    ctx.db.select().from(schema.savingsGoals),
    requireBudgetProfile(ctx.db, input?.profileId),
  ]);
  const profileId = targetProfile.id;
  // Percentage vs flat-dollar is decided per profile.
  const resolvedByGoal = await getResolvedGoalAllocations(
    ctx.db,
    goals,
    profileId,
  );
  const active = goals.filter((g) => g.isActive);
  const funding = active.map((g) => resolvedByGoal.get(g.id)!);
  const targets = active
    .map((goal, index) => ({ goal, index, funding: funding[index]! }))
    .filter(
      (t) =>
        t.funding.allocationPercent != null &&
        (input?.goalId === undefined || t.goal.id === input.goalId),
    );
  if (targets.length === 0) return null;

  const surplus = await computeLiveMaxMonthlyFunding(ctx, profileId, {
    contributionProfileId: input?.contributionProfileId,
    salaryProfileId: input?.salaryProfileId,
    selection: input?.selection,
  });
  if (surplus === null || surplus <= 0) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        surplus === null
          ? NO_INCOME_POOL_REFUSAL
          : `Current income pool is zero or negative — ${cant}`,
    });
  }
  const fill = fillSavingsPool(funding, surplus);
  return { profileId, targets, funding, surplus, fill };
}

/** Why "Update %" can't lock in a percent, in the user's words. */
function lockInRefusalMessage(
  refusal: LockInRefusal,
  nameAt: (index: number) => string,
): string {
  const rest = "the income pool left after the dollar goals";
  if (refusal.reason === "noBase")
    return "The dollar goals take the whole income pool — no percent is left to update";
  if (refusal.reason === "overBase")
    return `${nameAt(refusal.index)} gets more than ${rest} — lower it first`;
  return `The percent goals take more than ${rest} — lower one first`;
}

export const profileAllocationProcedures = {
  // ══ PER-PROFILE SAVINGS FUNDING ══
  // A goal's funding (percent vs. flat dollar) is owned per budget profile, with no shared
  // default; every reader/writer resolves through getResolvedGoalAllocations.
  goalProfileAllocations: createTRPCRouter({
    /** Every active goal's funding for a given profile. */
    list: protectedProcedure
      .input(z.object({ profileId: zId }))
      .query(async ({ ctx, input }) => {
        const goals = await ctx.db
          .select()
          .from(schema.savingsGoals)
          .where(eq(schema.savingsGoals.isActive, true))
          .orderBy(asc(schema.savingsGoals.priority));
        const resolved = await getResolvedGoalAllocations(
          ctx.db,
          goals,
          input.profileId,
        );
        return goals.map((g) => {
          const r = resolved.get(g.id)!;
          return {
            goalId: g.id,
            name: g.name,
            isEmergencyFund: g.isEmergencyFund,
            allocationPercent: r.allocationPercent,
            monthlyContribution: r.monthlyContribution,
          };
        });
      }),
    /** Per-profile summary (monthly total + count of funded goals) for every budget
     *  profile, for the profile picker; uses the same resolver as `list`. */
    listSummaries: protectedProcedure.query(async ({ ctx }) => {
      const [goals, profiles] = await Promise.all([
        ctx.db
          .select()
          .from(schema.savingsGoals)
          .where(eq(schema.savingsGoals.isActive, true)),
        ctx.db
          .select({ id: schema.budgetProfiles.id })
          .from(schema.budgetProfiles),
      ]);
      return Promise.all(
        profiles.map(async (p) => {
          const resolved = await getResolvedGoalAllocations(
            ctx.db,
            goals,
            p.id,
          );
          let totalMonthlyAllocation = 0;
          let fundedGoalCount = 0;
          for (const r of resolved.values()) {
            totalMonthlyAllocation += r.monthlyContribution;
            if (r.monthlyContribution > 0 || (r.allocationPercent ?? 0) > 0)
              fundedGoalCount++;
          }
          return { profileId: p.id, totalMonthlyAllocation, fundedGoalCount };
        }),
      );
    }),
    /** Sets (goalId, profileId)'s funding as given (recalculate/lock-in derive it from the pool). */
    upsert: savingsProcedure
      .input(
        z.object({
          goalId: zId,
          profileId: zId,
          allocationPercent: z.number().min(0).max(100).nullable(),
          monthlyContribution: zMoneyNumber.min(0),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        await upsertGoalProfileAllocation(
          ctx.db,
          input.goalId,
          input.profileId,
          {
            allocationPercent: input.allocationPercent,
            monthlyContribution: input.monthlyContribution,
          },
        );
        return { ok: true };
      }),
    /** Set every active goal's funding to $0/no-percent for one profile. */
    resetAllToZero: savingsProcedure
      .input(z.object({ profileId: zId }))
      .mutation(async ({ ctx, input }) => {
        const goals = await ctx.db
          .select({ id: schema.savingsGoals.id })
          .from(schema.savingsGoals)
          .where(eq(schema.savingsGoals.isActive, true));
        // All goals or none.
        await ctx.db.transaction((tx) =>
          resetProfileAllocationsToZero(
            tx,
            goals.map((g) => g.id),
            input.profileId,
          ),
        );
        return { ok: true };
      }),
  }),

  /**
   * The only path that moves a percentage goal's dollars: fills the live pool ($ goals first)
   * and stores each one's amount as the target profile's allocation (default: active).
   * Omitting goalId recalculates every percentage goal from one pool snapshot.
   */
  recalculateAllocation: savingsProcedure
    .input(
      z
        .object({
          goalId: zId.optional(),
          profileId: zId.optional(),
          // The caller's resolved pay-profile selection, so the pool matches its preview.
          contributionProfileId: zId.optional(),
          salaryProfileId: zId.optional(),
          selection: payProfileSelectionSchema.optional(),
        })
        .optional(),
    )
    .mutation(async ({ ctx, input }) => {
      const pool = await fillLivePool(
        ctx,
        input,
        "can't recalculate allocations",
      );
      if (!pool) return { updated: 0 };

      await ctx.db.transaction(async (tx) => {
        for (const t of pool.targets) {
          await upsertGoalProfileAllocation(tx, t.goal.id, pool.profileId, {
            allocationPercent: t.funding.allocationPercent,
            monthlyContribution: pool.fill.amounts[t.index]!,
          });
        }
      });

      return { updated: pool.targets.length };
    }),

  /**
   * Inverse of recalculateAllocation: keeps the dollar amount and recomputes
   * allocation_percent as its share of the live pool left after the $ goals (lockInPercents).
   */
  lockInAllocationPercent: savingsProcedure
    .input(
      z
        .object({
          goalId: zId.optional(),
          profileId: zId.optional(),
          // See computeLiveMaxMonthlyFunding's `income` param docblock.
          contributionProfileId: zId.optional(),
          salaryProfileId: zId.optional(),
          selection: payProfileSelectionSchema.optional(),
        })
        .optional(),
    )
    .mutation(async ({ ctx, input }) => {
      const pool = await fillLivePool(ctx, input, "can't compute a percent");
      if (!pool) return { updated: 0 };
      const lockIn = lockInPercents(
        pool.funding,
        pool.surplus,
        pool.targets.map((t) => t.index),
      );
      if (!("percents" in lockIn))
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: lockInRefusalMessage(
            lockIn,
            (i) => pool.targets.find((t) => t.index === i)!.goal.name,
          ),
        });

      await ctx.db.transaction(async (tx) => {
        for (const [k, t] of pool.targets.entries()) {
          await upsertGoalProfileAllocation(tx, t.goal.id, pool.profileId, {
            allocationPercent: lockIn.percents[k]!,
            monthlyContribution: t.funding.monthlyContribution,
          });
        }
      });

      return { updated: pool.targets.length };
    }),
};
