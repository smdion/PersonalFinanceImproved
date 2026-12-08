/**
 * The plan's yearly spending before and after retirement: each phase's budget profile and column
 * (active unless picked), contribution-linked items resolved to dollars, or a flat override.
 */
import type * as schema from "@/lib/db/schema";
import { pickBudgetProfileOrActive } from "@/lib/pure/budget/picked-profile";
import { resolveLinkedBudgetItemAmounts } from "@/server/services/budget/linked-items";
import { computeBudgetAnnualTotal } from "@/lib/pure/budget/annual-total";
import { clampBudgetColumn } from "@/lib/pure/budget/item-amount";
import type { Db } from "@/lib/db";
import { toNumber } from "@/lib/utils/numbers";
import {
  GONE_RETIREMENT_BUDGET_PROFILE_NOTE,
  pastTypedBudgetNote,
} from "@/lib/config/display-labels";
import { resolveRetirementBudget } from "./retirement-budget";
import type { RetirementData } from "./load";

/** The active profile's budget figures typed by year, as the engine reads them, and one note
 *  naming the years before the projection's first year: no year spends those (`spendingSourceOf`). */
export function typedBudgets(
  budgetOverrideRows: RetirementData["budgetOverrideRows"],
  activeProfileId: number | null,
  firstYear: number,
) {
  const budgetChanges = budgetOverrideRows.filter(
    (o) => o.profileId === activeProfileId,
  );
  const dbBudgetOverrides = budgetChanges.map((o) => ({
    year: o.projectionYear,
    value: toNumber(o.overrideMonthlyBudget),
    notes: o.notes ?? undefined,
  }));
  const pastYears = dbBudgetOverrides
    .map((o) => o.year)
    .filter((year) => year < firstYear)
    .sort((a, b) => a - b);
  const notes =
    pastYears.length > 0 ? [pastTypedBudgetNote(pastYears, firstYear)] : [];

  return { budgetChanges, dbBudgetOverrides, notes };
}

export async function resolvePhaseExpenses(
  db: Db,
  {
    allBudgetProfiles,
    allBudgetItems,
    globalActiveCol,
    retirementProfile,
    opts,
  }: {
    allBudgetProfiles: (typeof schema.budgetProfiles.$inferSelect)[];
    allBudgetItems: (typeof schema.budgetItems.$inferSelect)[];
    globalActiveCol: number;
    /** The viewed Retirement Profile, which holds the Retirement budget. */
    retirementProfile:
      typeof schema.retirementProfiles.$inferSelect | undefined;
    opts: {
      asOf: Date;
      contributionProfileId?: number;
      salaryProfileId?: number;
      accumulationBudgetProfileId?: number;
      accumulationBudgetColumn?: number;
      accumulationExpenseOverride?: number;
    };
  },
) {
  // Accumulation phase: profile + column
  // A picked profile that doesn't exist falls back to the active one
  // rather than making the phase's spending $0.
  const accProfile = pickBudgetProfileOrActive(
    allBudgetProfiles,
    opts.accumulationBudgetProfileId,
  );
  const accCol = clampBudgetColumn(
    accProfile,
    opts.accumulationBudgetColumn ?? globalActiveCol,
  );
  const accItems = accProfile
    ? allBudgetItems.filter((i) => i.profileId === accProfile.id)
    : [];
  // Decumulation phase: the Retirement budget's profile + column
  const retirementBudget = resolveRetirementBudget(retirementProfile);
  // A pick naming a deleted Budget Profile (a database without foreign-key
  // checks) reads as none chosen, its column too: today's Budget, with a note.
  const pickedId = retirementBudget.profileId;
  const decumulationPickGone =
    pickedId != null && !allBudgetProfiles.some((p) => p.id === pickedId);
  const decProfile = pickBudgetProfileOrActive(allBudgetProfiles, pickedId);
  const decCol = clampBudgetColumn(
    decProfile,
    (decumulationPickGone ? undefined : retirementBudget.column) ??
      globalActiveCol,
  );
  const decumulationItems = decProfile
    ? allBudgetItems.filter((i) => i.profileId === decProfile.id)
    : [];

  // A typed amount, $0 included, sets the phase's spending: its lines don't count.
  const accumulationTyped = opts.accumulationExpenseOverride != null;
  const decumulationTyped = retirementBudget.annualExpenses != null;
  // Resolved through the contribution-account chain computeActiveSummary uses:
  // raw `amounts` is stale for contribution-linked items.
  const accNumColumns = accProfile?.columnLabels.length ?? 1;
  const decumulationNumColumns = decProfile?.columnLabels.length ?? 1;
  const dated = { db, scope: { asOf: opts.asOf } };
  const resolvedAccItems = accumulationTyped
    ? accItems
    : await resolveLinkedBudgetItemAmounts(dated, accItems, accNumColumns, {
        contribProfileId: opts.contributionProfileId ?? null,
        salaryProfileId: opts.salaryProfileId ?? null,
      });
  const resolvedDecumulationItems = decumulationTyped
    ? decumulationItems
    : await resolveLinkedBudgetItemAmounts(
        dated,
        decumulationItems,
        decumulationNumColumns,
        {
          contribProfileId: opts.contributionProfileId ?? null,
          salaryProfileId: opts.salaryProfileId ?? null,
        },
      );
  const accumulationExpenses =
    opts.accumulationExpenseOverride ??
    computeBudgetAnnualTotal(resolvedAccItems, accCol, accProfile);
  const decumulationExpenses =
    retirementBudget.annualExpenses ??
    computeBudgetAnnualTotal(resolvedDecumulationItems, decCol, decProfile);
  return {
    accProfile,
    accCol,
    decProfile,
    decCol,
    accumulationExpenses,
    accumulationTyped,
    /** The part of that budget that is contribution lines. */
    accumulationContributionLines: accumulationTyped
      ? 0
      : computeBudgetAnnualTotal(
          resolvedAccItems.filter((i) => i.contributionAccountId != null),
          accCol,
          accProfile,
        ),
    decumulationExpenses,
    decumulationTyped,
    /** The Retirement budget's source, as resolveRetirementBudget picked it. */
    retirementBudget,
    /** A typed amount spends no profile, so a gone pick then goes unsaid. */
    notes:
      decumulationPickGone && !decumulationTyped
        ? [GONE_RETIREMENT_BUDGET_PROFILE_NOTE]
        : [],
  };
}
