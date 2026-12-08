/** Shared helpers for retirement section components. */
import { DEFAULT_ROTH_BRACKET_TARGET } from "@/lib/constants";
import { RAISE_RATE_NOT_SET } from "@/lib/config/display-labels";
import { formatPercent } from "@/lib/utils/format";
import { buildSettingsPatch } from "./settings-patch";
import type { Settings, UpsertSettingsInput } from "./types";

/** Convert a decimal string (e.g. '0.04') to a whole-number string for display ('4'). */
export function decimalToWhole(v: string): string {
  const n = parseFloat(v);
  if (isNaN(n)) return "0";
  return String(Math.round(n * 10000) / 100); // 0.04 → 4
}

/** A raise rate as an edit field's whole-number text; none stored is empty. */
export function raiseRateField(v: string | null): string {
  return v == null ? "" : decimalToWhole(v);
}

/** The edit field's text as shown: a percent, or "Not set" when empty. */
export function raiseRateLabel(v: string): string {
  return v === "" ? RAISE_RATE_NOT_SET : formatPercent(Number(v) / 100, 2);
}

/** Convert a whole-number string (e.g. '4') to a decimal string for storage ('0.04').
 *  Text with no number (a cleared field) is null: no edit, never 0. */
export function wholeToDecimal(v: string): string | null {
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  return String(Math.round(n * 100) / 10000); // 4 → 0.04
}

/** The payload for one percent field typed as a whole number ("4" → 0.04); a
 *  cleared field (no number) is null: no edit. */
export function buildPercentPatch(
  current: Settings,
  field: string,
  wholePercent: string,
): UpsertSettingsInput | null {
  const decimal = wholeToDecimal(wholePercent);
  return decimal == null
    ? null
    : buildSettingsPatch(current, { [field]: decimal });
}

/** A stored Roth bracket target as a number: null or undefined gives the
 *  default; an empty string gives 0, as `Number("")` does. */
export function rothTargetOf(stored: string | null | undefined): number {
  return Number(stored ?? DEFAULT_ROTH_BRACKET_TARGET);
}
