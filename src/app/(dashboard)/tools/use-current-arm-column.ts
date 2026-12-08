"use client";

import { SK_BUDGET_ACTIVE_COLUMN } from "@/lib/constants/settings-keys";
import { useIntegerSetting } from "@/lib/hooks/use-profile-id-setting";
import { resolveBudgetColumn } from "@/lib/pure/budget/item-amount";

/**
 * The Relocation current arm's budget column: the one picked, else the Budget page's active
 * column inside the arm's profile's columns (at least 0, as a comparison stores it). Null while
 * the active column is loading and none is picked, so nothing is sent or saved for column 0.
 */
export function useCurrentArmColumn(
  profile: { columnLabels: readonly string[] } | undefined,
  picked: number | null,
): number | null {
  const [activeColumn, , loaded] = useIntegerSetting(
    SK_BUDGET_ACTIVE_COLUMN,
    0,
  );
  if (picked !== null) return picked;
  return loaded
    ? Math.max(0, resolveBudgetColumn(profile, activeColumn))
    : null;
}
