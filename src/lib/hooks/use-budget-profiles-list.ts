"use client";

import { trpc } from "@/lib/trpc";

/**
 * Every budget profile's name, active mark and columns (`budget.listProfileChoices`, no
 * input), so every caller shares one cache entry. The totals are in useBudgetProfileTotals.
 */
export function useBudgetProfilesList() {
  return trpc.budget.listProfileChoices.useQuery();
}
