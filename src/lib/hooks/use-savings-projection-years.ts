"use client";

import { SK_SAVINGS_PROJECTION_YEARS } from "@/lib/constants/settings-keys";
import { usePersistedSetting } from "@/lib/hooks/use-persisted-setting";

/** The years the Savings page projects: every upcoming savings figure counts
 *  the planned spending in these years. */
export function useSavingsProjectionYears() {
  return usePersistedSetting<number>(SK_SAVINGS_PROJECTION_YEARS, 3);
}
