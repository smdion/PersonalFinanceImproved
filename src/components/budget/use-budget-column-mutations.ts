"use client";

/**
 * Budget column mutations (add, remove, rename, months). updateColumnMonths
 * also invalidates listProfiles for the sidebar's weighted annual total.
 */

import { trpc } from "@/lib/trpc";
import { useInvalidateBudget } from "./use-invalidate-budget";

export function useBudgetColumnMutations() {
  const { invalidateSummary, invalidateSummaryAndProfiles } =
    useInvalidateBudget();
  const utils = trpc.useUtils();

  const addColumn = trpc.budget.addColumn.useMutation({
    onSuccess: invalidateSummary,
  });
  // Removing a column also moves the stored column settings (read through
  // the settings list), Retirement Profiles' columns and retirement figures.
  const removeColumn = trpc.budget.removeColumn.useMutation({
    onSuccess: () => {
      invalidateSummary();
      utils.settings.appSettings.list.invalidate();
      utils.retirement.retirementProfiles.invalidate();
      utils.projection.invalidate();
    },
  });
  const renameColumn = trpc.budget.renameColumn.useMutation({
    onSuccess: invalidateSummary,
  });
  const updateColumnMonths = trpc.budget.updateColumnMonths.useMutation({
    onSuccess: invalidateSummaryAndProfiles,
  });

  return {
    addColumn,
    removeColumn,
    renameColumn,
    updateColumnMonths,
  };
}
