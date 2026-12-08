/** Display constants and styling for the projection card: the depleted-balance rule, Roth conversion bracket presets, tooltip accent colors, account-category labels, and the advisor-shared tooltip text. Strategy event marker styles live in strategy-event-style.ts (they pull in the large strategy config). */
import {
  getAllCategories,
  getAccountTypeConfig,
} from "@/lib/config/account-types";
import type { TipColor } from "./types";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** A balance under $1 shows as depleted: the engine reports parts to the
 *  cent, and a draw can leave cents behind. */
export const isDepleted = (balance: number) => balance < 1;
/** Roth conversion target bracket presets for the decumulation form dropdown. */
export const ROTH_CONVERSION_BRACKET_PRESETS = [
  "0",
  "0.1",
  "0.12",
  "0.22",
  "0.24",
  "0.32",
  "0.35",
];

// Tooltip accent colors for every projection tooltip. Tooltip surfaces are always dark,
// so these are STATIC shades with no `--c-*` override in globals.css (red-400 is remapped
// but still reads on dark). Theme-adaptive surfaces use `--c-*` classes, not this map.
export const tipColorClass: Record<TipColor, string> = {
  green: "text-green-400",
  blue: "text-blue-400",
  red: "text-red-400",
  amber: "text-amber-400",
  emerald: "text-emerald-300",
  violet: "text-violet-400",
  gray: "text-slate-400", // matches this feature's own pre-existing muted/neutral convention (tooltip-renderer.tsx's meta/meta2/tax-split lines)
  teal: "text-teal-400", // SS accent
  purple: "text-purple-300", // MC accent
};

/** Display label for an account category. */
export const catDisplayLabel: Record<string, string> = Object.fromEntries(
  getAllCategories().map((cat) => [
    cat,
    getAccountTypeConfig(cat).displayLabel,
  ]),
);

// --- Shared calculation helpers ---

// Re-exported from lib/pure so the advisor report and the tooltip call sites
// share one implementation.
export {
  formatDiscretionaryTierBreakdown,
  formatRmdDivisorDetail,
} from "@/lib/pure/advice/report/withdrawal-strategy-narrative";
