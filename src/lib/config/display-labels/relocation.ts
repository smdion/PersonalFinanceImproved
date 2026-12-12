// Relocation tool labels: the notes that say why a scenario is read differently from what was
// typed, the notes on a large purchase a query reads differently or leaves out of a figure, and
// the contribution profile's "Incomplete" tooltip.
import { formatCurrency } from "@/lib/utils/format";
import { NO_PAY_THIS_YEAR } from "@/lib/config/display-labels/no-pay";
import type {
  RelocationReason,
  RelocationSide,
  YearAdjustmentGap,
} from "@/lib/config/relocation-reasons";

/** The "Incomplete" badge's tooltip on a contribution profile's totals. */
export const INCOMPLETE_CONTRIBUTIONS_TIP = `Some contribution accounts have ${NO_PAY_THIS_YEAR} and are excluded from this total.`;

const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`;
const years = (term: number) =>
  `${term} ${Math.abs(term) === 1 ? "year" : "years"}`;

const AMOUNT = { rule: "An amount is $0 or more", show: formatCurrency };
const RATE = { rule: "A rate is 0% to 100%", show: percent };
const TERM = {
  rule: "A term is a whole number of years from 0 to 50",
  show: years,
};

/** Each large purchase field a query reads leniently: its purchase form label, what a save
 *  takes, and how a value prints. */
const LARGE_PURCHASE_FIELD = {
  purchasePrice: { label: "Purchase Price", ...AMOUNT },
  downPaymentPercent: { label: "Down Payment", ...RATE },
  loanRate: { label: "Loan Rate", ...RATE },
  loanTermYears: { label: "Loan Term", ...TERM },
  ongoingMonthlyCost: { label: "Ongoing Monthly Cost", ...AMOUNT },
  saleProceeds: { label: "Sale Proceeds", ...AMOUNT },
} as const;

export type LargePurchaseReadField = keyof typeof LARGE_PURCHASE_FIELD;

/** The note on a stored large purchase field read as `read` instead of `stored`. */
export function largePurchaseReadNote(
  name: string,
  field: LargePurchaseReadField,
  stored: number,
  read: number,
): string {
  const { label, rule, show } = LARGE_PURCHASE_FIELD[field];
  return `Large purchase "${name}", ${label}: ${show(stored)}. ${rule}, so it counts as ${show(read)}. To change it, remove the purchase and add it again.`;
}

/** Why the FI projection leaves a purchase year's cash out of its balances, by the run's reason. */
const LEFT_OUT_PURCHASE_REASON = {
  retirementYear: (year: number) => `${year} is a retirement year`,
  outsideProjection: (year: number) =>
    `${year} is past the projection's last year`,
} as const;

/** The note on a purchase year whose net cash (below $0: paid out) the FI projection leaves out
 *  of its balances. */
export function largePurchaseLeftOutNote(
  names: string,
  year: number,
  net: number,
  reason: keyof typeof LEFT_OUT_PURCHASE_REASON,
): string {
  const cash = net < 0 ? "cash paid" : "net sale gain";
  return `Large purchase "${names}": its ${formatCurrency(Math.abs(net))} ${cash} in ${year} isn't in the FI projection's balances, because ${LEFT_OUT_PURCHASE_REASON[reason](year)}.`;
}

/** The note on a financed large purchase with no loan term, read as paid in full in its year. */
export function largePurchaseNoTermNote(name: string, year: number): string {
  return `Large purchase "${name}" is financed with no ${LARGE_PURCHASE_FIELD.loanTermYears.label}, so it counts as paid in full in ${year}. To spread its cost, remove the purchase and add it again with a ${LARGE_PURCHASE_FIELD.loanTermYears.label}.`;
}

const RELOCATION_SIDE_LABEL: Record<RelocationSide, string> = {
  current: "Current Budget",
  relocation: "Relocation Budget",
};

function yearAdjustmentGapText(year: number, gap: YearAdjustmentGap): string {
  switch (gap) {
    case "profile-gone":
      return `The ${year} year adjustment names a Budget Profile that no longer exists, so ${year} spends the relocation budget. Pick a Budget Profile or type an amount for ${year}.`;
    case "no-column":
      return `The ${year} year adjustment names a Budget Profile but no column, so ${year} spends the relocation budget. Pick a column or type an amount for ${year}.`;
    case "negative-amount":
      return `The ${year} year adjustment's typed amount is below $0, so ${year} spends the relocation budget. Type $0 or more, or pick a Budget Profile for ${year}.`;
  }
}

/** A year adjustment chip's words for its gap: its typed amount, or its Budget Profile's name. */
export function yearAdjustmentGapLabel(
  gap: YearAdjustmentGap,
  chip: { typed: string; profileName: string },
): string {
  switch (gap) {
    case "negative-amount":
      return `${chip.typed}, below $0: spends the budget`;
    case "profile-gone":
      return "Budget Profile not found";
    case "no-column":
      return `${chip.profileName}, no column`;
  }
}

/** A relocation reason as the note the Tools page shows. */
export function relocationReasonText(reason: RelocationReason): string {
  switch (reason.kind) {
    case "typed-amount-below-zero":
      return `The ${RELOCATION_SIDE_LABEL[reason.side]}'s custom amount, ${formatCurrency(reason.monthly)} a month, is below $0, so it spends its Budget Profile. Enter $0 or more, or clear it.`;
    case "year-adjustment-gap":
      return yearAdjustmentGapText(reason.year, reason.gap);
    case "fi-not-reached-by-retirement":
      return "With the relocation budget, your portfolio may not reach the FI target by retirement age. Consider increasing contributions or extending the timeline.";
  }
}
