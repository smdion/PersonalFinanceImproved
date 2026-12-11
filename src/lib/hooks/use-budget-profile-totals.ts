"use client";

import { trpc } from "@/lib/trpc";

/**
 * Every budget profile with its totals and "Unspent" (`budget.listProfiles`, no input). Only
 * the screens that show them read it; the shell reads the light list (useBudgetProfilesList).
 */
export function useBudgetProfileTotals() {
  return trpc.budget.listProfiles.useQuery();
}
