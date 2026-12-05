/** A Roth conversion's tax: the year's tax with it less the tax without it (IRC § 408A(d)(3)). */
import { roundToCents, safeDivide } from "../../utils/math";
import { MAX_EFFECTIVE_TAX_RATE } from "../../constants";
import { estimateEffectiveTaxRate } from "./tax-estimation";
import { deductionResidual } from "./deduction-residual";
import type { WithholdingBracket } from "./tax-estimation";
import type { ConversionIncome } from "./conversion-income";

/** The year's tables a conversion's tax is priced on. */
export interface ConversionTaxTables {
  taxBrackets: WithholdingBracket[];
  taxMultiplier?: number;
  standardDeduction?: number;
}

/** The year's tax on `income` (gross), rounded to cents. */
function yearTax(income: number, t: ConversionTaxTables): number {
  if (income <= 0) return 0;
  return roundToCents(
    income *
      estimateEffectiveTaxRate(
        income,
        t.taxBrackets,
        t.taxMultiplier,
        t.standardDeduction,
      ),
  );
}

/** The largest gross income whose year tax (`estimateEffectiveTaxRate` × income: the brackets'
 *  piecewise-linear schedule × the multiplier, capped at MAX_EFFECTIVE_TAX_RATE) is at most
 *  `tax`, solved bracket by bracket. */
function incomeForTax(tax: number, t: ConversionTaxTables): number {
  const brackets = t.taxBrackets;
  const multiplier = t.taxMultiplier ?? 1;
  const first = brackets[0];
  // No brackets or no multiplier: the year is untaxed, any income fits.
  if (!first || multiplier <= 0) return Infinity;
  const residual =
    t.standardDeduction == null
      ? 0
      : deductionResidual(brackets, t.standardDeduction);
  const target = safeDivide(tax, multiplier);
  // Below every bracket's base: the schedule is untaxed to the first threshold.
  let scheduleIncome = first.threshold;
  for (let i = brackets.length - 1; i >= 0; i--) {
    const b = brackets[i]!;
    if (b.baseWithholding > target) continue;
    const next = brackets[i + 1]?.threshold ?? Infinity;
    scheduleIncome =
      b.rate > 0
        ? Math.min(next, b.threshold + (target - b.baseWithholding) / b.rate)
        : next;
    break;
  }
  return Math.max(scheduleIncome + residual, tax / MAX_EFFECTIVE_TAX_RATE);
}

/** A conversion's year with its tax sale's gains: the year's taxable benefits, and the conversion's
 *  ordinary tax (on itself and the benefits it and the gains make taxable). */
export type ConversionSaleYear = (saleGains: number) => {
  taxableSS: number;
  ordinaryTax: number;
};

/** A conversion's whole tax from its ordinary tax: `conversion` and its year by its tax sale's gains
 *  in; what it adds to the year's other tax included. */
export type ConversionTaxOnTop = (
  conversion: number,
  withSale: ConversionSaleYear,
) => number;

/** A year's conversion tax terms: the whole tax, and the gain a sale of `sold` realizes. */
export type ConversionTaxTerms = {
  tax: ConversionTaxOnTop;
  saleGainsOf: (sold: number) => number;
};

/** A conversion's tax, `c` → its whole tax with `onTop`, else its income's tax alone. Gains count
 *  in provisional income as a conversion does (Pub 915 line 3), so the benefits read `c + gains`. */
function conversionTaxOf(
  yearTaxableIncome: number,
  t: ConversionTaxTables,
  income: Pick<ConversionIncome, "ordinary" | "taxableSS">,
  onTop?: ConversionTaxOnTop,
): (c: number) => number {
  const ordinaryTax = (c: number, gains: number) =>
    conversionTaxCost(yearTaxableIncome, income.ordinary(c, gains), t);
  if (!onTop) return (c) => ordinaryTax(c, 0);
  return (c) =>
    onTop(c, (gains) => ({
      taxableSS: income.taxableSS(c + gains),
      ordinaryTax: ordinaryTax(c, gains),
    }));
}

/** The year's tables and, when the year names a tax sale, its tax terms (`conversionTaxOnTop`). */
export type ConversionPricing = ConversionTaxTables & {
  taxTerms?: ConversionTaxTerms;
};

/** The gains a conversion's tax sale realizes, `c` → the gains of its whole tax; undefined with no
 *  tax terms (nothing names a sale). */
export function conversionSaleGains(
  yearTaxableIncome: number,
  t: ConversionPricing,
  income: Pick<ConversionIncome, "ordinary" | "taxableSS">,
): ((c: number) => number) | undefined {
  const terms = t.taxTerms;
  if (!terms) return undefined;
  const taxOf = conversionTaxOf(yearTaxableIncome, t, income, terms.tax);
  return (c) => terms.saleGainsOf(taxOf(c));
}

/** The conversion `cash` (the Retirement brokerage) pays the tax of, that tax (on the income it adds,
 *  `income`, and with `t.taxTerms` all it adds) and its sale's gains: the whole conversion when it
 *  covers it, else the largest whole-cent conversion whose rounded tax it can pay (0 when none). */
export function conversionTaxPaid(
  yearTaxableIncome: number,
  conversion: number,
  cash: number,
  t: ConversionPricing,
  income: Pick<ConversionIncome, "added" | "ordinary" | "within" | "taxableSS">,
): { conversion: number; tax: number; saleGains: number } {
  const onTop = t.taxTerms?.tax;
  const taxOf = conversionTaxOf(yearTaxableIncome, t, income, onTop);
  const paid = (c: number, tax: number) => ({
    conversion: c,
    tax,
    saleGains: t.taxTerms ? t.taxTerms.saleGainsOf(tax) : 0,
  });
  const tax = taxOf(conversion);
  if (cash >= tax) return paid(conversion, tax);
  const ordinaryOnly = largestConversionTaxPaid(
    yearTaxableIncome,
    conversion,
    cash,
    t,
    income,
  );
  // The whole tax is at least the ordinary tax: the conversion it pays is at most that one.
  const shrunk = onTop
    ? largestFitting(ordinaryOnly, (c) => taxOf(c) <= cash)
    : ordinaryOnly;
  return paid(shrunk, shrunk > 0 ? taxOf(shrunk) : 0);
}

/** The largest whole-cent amount, at most `upTo`, that `fits` (0 when none); `fits` holds for every
 *  amount below one it holds for, as a tax that rises with the conversion does. */
function largestFitting(upTo: number, fits: (amount: number) => boolean) {
  let over = Math.round(upTo * 100) + 1;
  let fitting = 0;
  if (!fits(0)) return 0;
  while (over - fitting > 1) {
    const mid = Math.floor((fitting + over) / 2);
    if (fits(mid / 100)) fitting = mid;
    else over = mid;
  }
  return fitting / 100;
}

/** The largest whole-cent amount, at most `upTo`, whose `measure` is at most `limit` (0 when none).
 *  `measure` rises at least a dollar a dollar, so the top less its excess fits: secant steps from
 *  there, each checked a cent above, then halving whatever is left. */
export function largestUnder(
  upTo: number,
  measure: (amount: number) => number,
  limit: number,
): number {
  let over = Math.round(upTo * 100);
  let overAt = measure(over / 100);
  if (overAt <= limit) return over / 100;
  let fit = Math.max(0, Math.floor(over - (overAt - limit) * 100));
  let fitAt = measure(fit / 100);
  if (fitAt > limit && fit > 0) {
    fit = 0;
    fitAt = measure(0);
  }
  if (fitAt > limit) return 0;
  const probe = (cents: number) => {
    const at = measure(cents / 100);
    if (at <= limit) [fit, fitAt] = [cents, at];
    else [over, overAt] = [cents, at];
    return at <= limit;
  };
  for (let step = 0; step < 6 && over - fit > 1; step++) {
    const share = (limit - fitAt) / (overAt - fitAt);
    const guess = fit + Math.floor(share * (over - fit));
    if (probe(Math.min(over - 1, Math.max(fit + 1, guess))) && over - fit > 1)
      probe(fit + 1);
  }
  while (over - fit > 1) probe(Math.floor((fit + over) / 2));
  return fit / 100;
}

/** The largest whole-cent conversion, at most `conversion`, whose rounded tax `cash` pays. */
function largestConversionTaxPaid(
  yearTaxableIncome: number,
  conversion: number,
  cash: number,
  t: ConversionTaxTables,
  income: Pick<ConversionIncome, "added" | "within">,
): number {
  const paid = Math.max(0, cash);
  // Solved on the unrounded tax without it, so the conversion's own tax is the cash.
  const taxWithout =
    yearTaxableIncome > 0
      ? yearTaxableIncome *
        estimateEffectiveTaxRate(
          yearTaxableIncome,
          t.taxBrackets,
          t.taxMultiplier,
          t.standardDeduction,
        )
      : 0;
  const solved = incomeForTax(taxWithout + paid, t);
  // In cents from here; `fits` is the engine's own rounded tax.
  const fits = (cents: number) =>
    conversionTaxCost(yearTaxableIncome, income.added(cents / 100), t) <= paid;
  const maxCents = Math.round(conversion * 100);
  let cents = Math.max(
    0,
    Math.min(
      maxCents,
      Math.floor(income.within(solved - yearTaxableIncome) * 100 + 1e-6),
    ),
  );
  // The solve is exact on the unrounded tax: step down past float residue,
  // then up while the rounded tax still fits (doubling, then halving).
  for (let i = 0; cents > 0 && !fits(cents) && i < 100; i++) cents--;
  if (!fits(cents)) cents = 0;
  let step = 1;
  while (step < 2 ** 40 && cents + step <= maxCents && fits(cents + step)) {
    cents += step;
    step *= 2;
  }
  while (step > 1) {
    step /= 2;
    if (cents + step <= maxCents && fits(cents + step)) cents += step;
  }
  return cents / 100;
}

/** The incremental tax of a conversion adding `addedIncome` on top of `yearTaxableIncome`:
 *  tax(income + added) − tax(income), not effective_rate × conversion. */
export function conversionTaxCost(
  yearTaxableIncome: number,
  addedIncome: number,
  t: ConversionTaxTables,
): number {
  return roundToCents(
    Math.max(
      0,
      yearTax(yearTaxableIncome + addedIncome, t) -
        yearTax(yearTaxableIncome, t),
    ),
  );
}
