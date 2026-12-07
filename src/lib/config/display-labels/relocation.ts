// Relocation tool labels: the notes on a large purchase a query reads differently (a stored field
// out of the save's range, or a financed purchase with no loan term) or leaves out of a figure.
import { formatCurrency } from "@/lib/utils/format";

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
